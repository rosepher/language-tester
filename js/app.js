import { supabase, getCurrentUser } from './supabase.js';

const user = await getCurrentUser();
if (user?.role === 'teacher') {
  const link = document.getElementById('login-link');
  if (link) {
    link.textContent = 'Панель преподавателя';
    link.href = 'teacher/dashboard.html';
  }
}
if (user?.role === 'student') {
  document.getElementById('student-greeting').hidden = false;
  document.getElementById('student-greeting').textContent = 'Вы вошли как ' + (user.full_name || user.email) + '.';
  document.getElementById('student-login-link').textContent = 'Выйти';
  document.getElementById('student-login-link').href = '#';
  document.getElementById('student-login-link').onclick = async (event) => {
    event.preventDefault();
    await supabase.auth.signOut();
    window.location.reload();
  };
  document.getElementById('register-link').hidden = true;
}

async function loadTests() {
  const lang = document.getElementById('filter-lang').value;
  const level = document.getElementById('filter-level').value;
  let query = supabase.from('tests').select('*').eq('is_published', true)
    .order('language', { ascending: true }).order('level', { ascending: true });
  if (lang) query = query.eq('language', lang);
  if (level) query = query.eq('level', level);

  const { data, error } = await query;
  const list = document.getElementById('tests-list');
  if (error) {
    list.textContent = 'Ошибка загрузки: ' + error.message;
    return;
  }
  if (!data?.length) {
    list.innerHTML = '<p class="muted">Тестов пока нет.</p>';
    return;
  }

  const testIds = data.map(test => test.id);
  const { data: questionRows, error: countError } = await supabase
    .from('questions').select('test_id').in('test_id', testIds);
  if (countError) {
    list.textContent = 'Не удалось загрузить список вопросов: ' + countError.message;
    return;
  }
  const counts = {};
  (questionRows || []).forEach(row => { counts[row.test_id] = (counts[row.test_id] || 0) + 1; });

  list.innerHTML = data.map(test => {
    const flag = test.language === 'english' ? '🇬🇧' : '🇪🇸';
    const count = counts[test.id] || 0;
    const disabled = count === 0 ? 'disabled style="opacity:.5;cursor:not-allowed;"' : '';
    return `
      <div class="lang-card">
        <div class="flag">${flag}</div>
        <h2>${escapeHtml(test.title)}</h2>
        <p class="muted">${escapeHtml(test.description || test.language + ' · ' + test.level.toUpperCase())}</p>
        <p class="muted" style="font-size:.85rem;">${count} ${count === 1 ? 'вопрос' : (count < 5 ? 'вопроса' : 'вопросов')}</p>
        <button class="btn" data-test-id="${test.id}" ${disabled}>${count === 0 ? 'Нет вопросов' : 'Начать тест →'}</button>
      </div>`;
  }).join('');

  list.querySelectorAll('[data-test-id]').forEach(button => {
    button.addEventListener('click', () => startTest(button.dataset.testId));
  });
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}

function startTest(testId) {
  if (!user || user.role !== 'student') {
    alert('Чтобы пройти тест, войдите или зарегистрируйтесь как ученик.');
    window.location.href = 'student-login.html';
    return;
  }
  window.location.href = `test.html?test_id=${encodeURIComponent(testId)}`;
}

document.getElementById('filter-lang').onchange = loadTests;
document.getElementById('filter-level').onchange = loadTests;
loadTests();