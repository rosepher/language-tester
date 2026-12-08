const result = JSON.parse(sessionStorage.getItem('lastResult') || 'null');
const main = document.querySelector('main');

if (!result) {
  main.innerHTML = '<div class="result-box"><h1>Результат не найден</h1><a href="index.html" class="btn">На главную</a></div>';
} else {
  const percent = Number(result.percent) || 0;
  document.getElementById('student-info').textContent =
    `${result.student_name} — ${result.language === 'english' ? 'English' : 'Español'} ${String(result.level).toUpperCase()}`;
  document.getElementById('score-percent').textContent = percent + '%';
  document.getElementById('result-details').textContent =
    `Правильных ответов: ${result.score} из ${result.total}`;

  let message = 'Стоит повторить материал.', grade = 'weak';
  if (percent >= 80) { message = 'Отличный результат!'; grade = 'excellent'; }
  else if (percent >= 60) { message = 'Хороший результат.'; grade = 'good'; }
  document.getElementById('score-circle').classList.add(grade);
  document.getElementById('result-text').textContent = message;

  const review = document.getElementById('review');
  (result.answers || []).forEach((answer, index) => {
    const item = document.createElement('article');
    item.className = 'review-item ' + (answer.is_correct ? 'correct' : 'wrong');

    const heading = document.createElement('p');
    const strong = document.createElement('strong');
    strong.textContent = `Вопрос ${index + 1}: `;
    heading.append(strong, document.createTextNode(answer.question_text));
    item.appendChild(heading);

    const userAnswer = document.createElement('p');
    userAnswer.textContent = 'Ваш ответ: ' + (answer.user_answer_text || 'Нет ответа');
    item.appendChild(userAnswer);

    const correctAnswer = document.createElement('p');
    correctAnswer.textContent = 'Правильный ответ: ' + answer.correct_answer_text;
    item.appendChild(correctAnswer);

    if (answer.explanation) {
      const explanation = document.createElement('p');
      explanation.className = 'muted';
      explanation.textContent = 'Пояснение: ' + answer.explanation;
      item.appendChild(explanation);
    }
    review.appendChild(item);
  });
}