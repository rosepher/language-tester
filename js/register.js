import { supabase } from './supabase.js';

const form = document.getElementById('register-form');
const errorEl = document.getElementById('error');
const successEl = document.getElementById('success');

form.onsubmit = async (event) => {
  event.preventDefault();
  errorEl.textContent = '';
  successEl.textContent = '';

  const fullName = document.getElementById('full-name').value.trim();
  const email = document.getElementById('email').value.trim();
  const password = document.getElementById('password').value;
  const passwordConfirm = document.getElementById('password-confirm').value;

  if (!fullName) {
    errorEl.textContent = 'Укажите имя и фамилию.';
    return;
  }
  if (password !== passwordConfirm) {
    errorEl.textContent = 'Пароли не совпадают.';
    return;
  }

  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { full_name: fullName, role: 'student' } }
  });

  if (error) {
    errorEl.textContent = 'Не удалось зарегистрироваться: ' + error.message;
    return;
  }

  if (data.user) {
    const { error: profileError } = await supabase.from('profiles').upsert({
      id: data.user.id,
      full_name: fullName,
      role: 'student'
    }, { onConflict: 'id' });

    if (profileError) {
      errorEl.textContent = 'Аккаунт создан, но профиль не сохранился. Обратитесь к администратору: ' + profileError.message;
      return;
    }
  }

  if (data.session) {
    window.location.href = 'index.html';
  } else {
    successEl.textContent = 'Регистрация почти завершена. Подтвердите email по ссылке из письма, затем войдите в аккаунт.';
    form.reset();
  }
};