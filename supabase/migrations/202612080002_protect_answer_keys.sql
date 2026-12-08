-- Apply only after the updated frontend is deployed.
-- Teacher question editing now uses the role-checked get_teacher_questions RPC.
-- Student tests use get_student_test_questions, which never returns correct_option.
revoke select on public.questions from anon, authenticated;
grant select (id, test_id, question_text, option_a, option_b, option_c, option_d,
              explanation, language, level, created_by)
  on public.questions to anon, authenticated;
