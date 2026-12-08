import { supabase, getCurrentUser } from './supabase.js';

const params = new URLSearchParams(location.search);
const testId = params.get('test_id');
const user = await getCurrentUser();

if (!user || user.role !== 'student') {
  window.location.href = 'student-login.html';
  throw new Error('Для прохождения теста требуется аккаунт ученика.');
}
if (!testId) {
  document.querySelector('.question-box').textContent = 'Не указан тест. Вернитесь на главную.';
  throw new Error('test_id не указан');
}

let currentTest = null;
let questions = [];
let current = 0;
let answers = [];
let timeLeft = 900;
let timerInterval = null;
let answered = false;
let finished = false;

function shuffle(array) {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

async function loadTest() {
  const { data: test, error: testError } = await supabase
    .from('tests').select('id,title,language,level,is_published')
    .eq('id', testId).single();

  if (testError || !test || !test.is_published) {
    document.querySelector('.question-box').textContent = 'Тест не найден или ещё не опубликован.';
    return;
  }
  currentTest = test;

  // RPC возвращает варианты ответов без correct_option.
  const { data, error } = await supabase.rpc('get_student_test_questions', { p_test_id: testId });
  if (error) {
    document.querySelector('.question-box').textContent =
      'Не удалось загрузить вопросы. Проверьте, применена ли SQL-миграция в Supabase. ' + error.message;
    return;
  }
  if (!data?.length) {
    document.querySelector('.question-box').textContent = 'В этом тесте пока нет вопросов.';
    return;
  }

  questions = data.map(row => {
    const options = [
      { key: 'a', text: row.option_a },
      { key: 'b', text: row.option_b },
      { key: 'c', text: row.option_c },
      { key: 'd', text: row.option_d }
    ];
    const shuffled = shuffle(options);
    return {
      id: row.id,
      question: row.question_text,
      options: shuffled,
      explanation: row.explanation || ''
    };
  });
  if (params.get('shuffle') !== '0') questions = shuffle(questions);

  document.getElementById('test-title').textContent = test.title;
  document.title = test.title + ' — LanguageTester';
  startTimer();
  renderQuestion();
}

function startTimer() {
  const timer = document.getElementById('timer');
  timerInterval = setInterval(() => {
    timeLeft--;
    timer.textContent = `${Math.floor(timeLeft / 60)}:${String(timeLeft % 60).padStart(2, '0')}`;
    if (timeLeft <= 60) timer.classList.add('warning');
    if (timeLeft <= 0) finishTest(true);
  }, 1000);
}

function renderQuestion() {
  answered = false;
  const question = questions[current];
  document.getElementById('counter').textContent = `Вопрос ${current + 1} из ${questions.length}`;
  document.getElementById('progress').style.width = (current / questions.length * 100) + '%';
  document.getElementById('question').textContent = question.question;
  document.getElementById('feedback').textContent = '';
  document.getElementById('next-btn').style.display = 'none';
  const options = document.getElementById('options');
  options.innerHTML = '';
  question.options.forEach((option, index) => {
    const button = document.createElement('button');
    button.className = 'option-btn';
    button.textContent = `${'ABCD'[index]}) ${option.text}`;
    button.onclick = () => selectAnswer(index);
    options.appendChild(button);
  });
}

function selectAnswer(index) {
  if (answered || finished) return;
  answered = true;
  const question = questions[current];
  const selected = question.options[index];
  document.querySelectorAll('.option-btn').forEach(button => { button.disabled = true; });
  answers.push({
    question_id: question.id,
    user_answer: selected.key,
    question: question.question,
    selected_text: selected.text,
    options: question.options.map(option => ({ key: option.key, text: option.text }))
  });
  const nextButton = document.getElementById('next-btn');
  nextButton.style.display = 'block';
  nextButton.textContent = current === questions.length - 1 ? 'Завершить тест' : 'Далее →';
}

document.getElementById('next-btn').onclick = () => {
  if (!answered || finished) return;
  current++;
  if (current < questions.length) renderQuestion();
  else finishTest();
};

async function finishTest(timedOut = false) {
  if (finished) return;
  finished = true;
  clearInterval(timerInterval);
  if (timedOut) {
    const answeredIds = new Set(answers.map(answer => String(answer.question_id)));
    questions.forEach(question => {
      if (!answeredIds.has(String(question.id))) {
        answers.push({ question_id: question.id, user_answer: '' });
      }
    });
  }
  document.getElementById('next-btn').disabled = true;
  document.getElementById('progress').style.width = '100%';
  document.querySelector('.question-box').innerHTML = '<p>Проверяем ответы и сохраняем результат…</p>';

  const { data, error } = await supabase.rpc('submit_student_test', {
    p_test_id: testId,
    p_answers: answers.map(answer => ({
      question_id: answer.question_id,
      user_answer: answer.user_answer
    }))
  });

  if (error) {
    document.querySelector('.question-box').innerHTML =
      '<p class="error">Не удалось сохранить результат: ' + escapeHtml(error.message) +
      '</p><p>Обновите страницу или обратитесь к преподавателю.</p>';
    return;
  }
  sessionStorage.setItem('lastResult', JSON.stringify(data));
  window.location.href = 'result.html';
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}

loadTest();