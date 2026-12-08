-- Student accounts and server-side test evaluation.
-- Apply this file in Supabase SQL Editor before deploying the frontend changes.

alter table public.profiles
  add column if not exists full_name text;

alter table public.attempts
  add column if not exists student_id uuid references auth.users(id) on delete set null;

alter table public.profiles enable row level security;

-- Create the student profile inside the Auth transaction. This also works when
-- email confirmation is enabled and signUp does not return an authenticated session.
create or replace function public.create_student_profile_for_signup()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
begin
  insert into public.profiles (id, full_name, role)
  values (
    new.id,
    coalesce(nullif(btrim(new.raw_user_meta_data->>'full_name'), ''), split_part(new.email, '@', 1)),
    'student'
  )
  on conflict (id) do update
    set full_name = excluded.full_name
    where public.profiles.role = 'student';
  return new;
end;
$function$;

drop trigger if exists create_student_profile_after_signup on auth.users;
create trigger create_student_profile_after_signup
  after insert on auth.users
  for each row execute function public.create_student_profile_for_signup();

drop policy if exists "Students can read own profile" on public.profiles;
create policy "Students can read own profile"
  on public.profiles for select
  to authenticated
  using (id = auth.uid());

drop policy if exists "Students can create own student profile" on public.profiles;
create policy "Students can create own student profile"
  on public.profiles for insert
  to authenticated
  with check (id = auth.uid() and role = 'student');

drop policy if exists "Students can update own student profile" on public.profiles;
create policy "Students can update own student profile"
  on public.profiles for update
  to authenticated
  using (id = auth.uid() and role = 'student')
  with check (id = auth.uid() and role = 'student');

-- Keep answer keys out of direct PostgREST table reads. Teachers receive them
-- only through this role-checked function.
revoke select on public.questions from anon, authenticated;
grant select (id, test_id, question_text, option_a, option_b, option_c, option_d,
              explanation, language, level, created_by)
  on public.questions to anon, authenticated;

create or replace function public.get_teacher_questions(p_test_id bigint)
returns table (
  id bigint,
  test_id bigint,
  question_text text,
  option_a text,
  option_b text,
  option_c text,
  option_d text,
  correct_option text,
  explanation text,
  language text,
  level text,
  created_by uuid
)
language plpgsql
security definer
set search_path = public, auth
as $function$
begin
  if auth.uid() is null or not exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.role = 'teacher'
  ) then
    raise exception 'Доступ разрешён только преподавателю';
  end if;

  return query
    select q.id, q.test_id, q.question_text, q.option_a, q.option_b, q.option_c,
           q.option_d, q.correct_option, q.explanation, q.language, q.level, q.created_by
    from public.questions q
    where q.test_id = p_test_id
    order by q.id desc;
end;
$function$;

revoke all on function public.get_teacher_questions(bigint) from public;
grant execute on function public.get_teacher_questions(bigint) to authenticated;

create or replace function public.get_student_test_questions(p_test_id bigint)
returns table (
  id bigint,
  question_text text,
  option_a text,
  option_b text,
  option_c text,
  option_d text,
  explanation text
)
language plpgsql
security definer
set search_path = public, auth
as $function$
begin
  if auth.uid() is null or not exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.role = 'student'
  ) then
    raise exception 'Требуется аккаунт ученика';
  end if;

  if not exists (
    select 1 from public.tests t where t.id = p_test_id and t.is_published = true
  ) then
    raise exception 'Тест не найден или не опубликован';
  end if;

  return query
    select q.id, q.question_text, q.option_a, q.option_b, q.option_c, q.option_d, q.explanation
    from public.questions q
    where q.test_id = p_test_id
    order by q.id;
end;
$function$;

create or replace function public.submit_student_test(p_test_id bigint, p_answers jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $function$
declare
  v_user_id uuid := auth.uid();
  v_student_name text;
  v_language text;
  v_level text;
  v_attempt_id public.attempts.id%type;
  v_total integer;
  v_score integer := 0;
  v_answer jsonb;
  v_question record;
  v_user_key text;
  v_user_text text;
  v_correct_text text;
  v_is_correct boolean;
  v_review jsonb := '[]'::jsonb;
  v_db_rows jsonb := '[]'::jsonb;
  v_answer_count integer := 0;
begin
  if v_user_id is null then
    raise exception 'Необходима авторизация';
  end if;

  select p.full_name into v_student_name
  from public.profiles p
  where p.id = v_user_id and p.role = 'student';

  if v_student_name is null or btrim(v_student_name) = '' then
    raise exception 'Профиль ученика не найден';
  end if;

  select t.language, t.level into v_language, v_level
  from public.tests t
  where t.id = p_test_id and t.is_published = true;

  if not found then
    raise exception 'Тест не найден или не опубликован';
  end if;

  if jsonb_typeof(p_answers) <> 'array' then
    raise exception 'Ответы должны быть переданы в виде массива';
  end if;

  select count(*) into v_total
  from public.questions q where q.test_id = p_test_id;

  if v_total = 0 then
    raise exception 'В тесте нет вопросов';
  end if;
  if (select count(distinct value->>'question_id') from jsonb_array_elements(p_answers)) <> v_total then
    raise exception 'Каждый вопрос должен иметь ровно один ответ';
  end if;

  for v_answer in select value from jsonb_array_elements(p_answers)
  loop
    v_answer_count := v_answer_count + 1;
    v_user_key := lower(coalesce(v_answer->>'user_answer', ''));
    if v_user_key not in ('', 'a', 'b', 'c', 'd') then
      raise exception 'Недопустимый вариант ответа';
    end if;

    select q.id, q.question_text, q.option_a, q.option_b, q.option_c, q.option_d,
           q.correct_option, q.explanation
      into v_question
      from public.questions q
      where q.id = (v_answer->>'question_id')::bigint
        and q.test_id = p_test_id;

    if not found then
      raise exception 'Вопрос не относится к выбранному тесту';
    end if;

    v_user_text := coalesce(case v_user_key
      when 'a' then v_question.option_a
      when 'b' then v_question.option_b
      when 'c' then v_question.option_c
      when 'd' then v_question.option_d
    end, 'Не отвечено');
    v_correct_text := case lower(v_question.correct_option)
      when 'a' then v_question.option_a
      when 'b' then v_question.option_b
      when 'c' then v_question.option_c
      when 'd' then v_question.option_d
    end;
    v_is_correct := v_user_key <> '' and v_user_key = lower(v_question.correct_option);

    if v_is_correct then v_score := v_score + 1; end if;

    v_review := v_review || jsonb_build_array(jsonb_build_object(
      'question_id', v_question.id,
      'question_text', v_question.question_text,
      'user_answer_text', v_user_text,
      'correct_answer_text', v_correct_text,
      'is_correct', v_is_correct,
      'explanation', coalesce(v_question.explanation, '')
    ));
    v_db_rows := v_db_rows || jsonb_build_array(jsonb_build_object(
      'question_id', v_question.id,
      'user_answer', v_user_key,
      'is_correct', v_is_correct
    ));
  end loop;

  if v_answer_count <> v_total then
    raise exception 'Количество ответов не совпадает с количеством вопросов';
  end if;

  -- Reuse the repository's existing RPCs so their table-column contract stays intact.
  select public.save_attempt(
    p_student_name => v_student_name,
    p_language => v_language,
    p_level => v_level,
    p_score => v_score,
    p_total => v_total,
    p_percent => round((v_score::numeric / v_total) * 100)::integer,
    p_test_id => p_test_id
  ) into v_attempt_id;

  if v_attempt_id is null then
    raise exception 'Не удалось создать попытку тестирования';
  end if;

  update public.attempts
    set student_id = v_user_id
    where id = v_attempt_id;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'attempt_id', v_attempt_id,
      'question_id', (item->>'question_id')::bigint,
      'user_answer', item->>'user_answer',
      'is_correct', (item->>'is_correct')::boolean
    )
  ), '[]'::jsonb)
  into v_db_rows
  from jsonb_array_elements(v_db_rows) as rows(item);

  perform public.save_attempt_answers(p_rows => v_db_rows);

  return jsonb_build_object(
    'attempt_id', v_attempt_id,
    'student_name', v_student_name,
    'language', v_language,
    'level', v_level,
    'score', v_score,
    'total', v_total,
    'percent', round((v_score::numeric / v_total) * 100)::integer,
    'answers', v_review
  );
end;
$function$;

revoke all on function public.get_student_test_questions(bigint) from public;
revoke all on function public.submit_student_test(bigint, jsonb) from public;
grant execute on function public.get_student_test_questions(bigint) to authenticated;
grant execute on function public.submit_student_test(bigint, jsonb) to authenticated;
