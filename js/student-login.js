import { supabase } from './supabase.js';

const form = document.getElementById('student-login-form');
const errorEl = document.getElementById('error');

form.onsubmit = async (event) => {
  event.preventDefault();
  errorEl.textContent = '';

  const email = document.getElementById('email').value.trim();
  const password = document.getElementById('password').value;
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    errorEl.textContent = 'Не удалось войти: ' + error.message;
    return;
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles').select('role').eq('id', data.user.id).single();

  if (profileError || profile?.role !== 'student') {
    await supabase.auth.signOut();
    errorEl.textContent = 'Этот аккаунт не зарегистрирован как ученик. Используйте вход для преподавателя, если у вас роль преподавателя.';
    return;
  }

  window.location.href = 'index.html';
};