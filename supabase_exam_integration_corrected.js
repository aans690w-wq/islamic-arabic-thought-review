/* =========================================================
   Supabase Exam Integration — Islamic Arabic Thought Review
   Add this script AFTER the existing page scripts and BEFORE </body>.
   It overrides only quiz/essay runtime functions. It does not alter DATA,
   styling, authentication, definitions, or lecture content.
   ========================================================= */
(() => {
  'use strict';

  const client = window.supabaseClient;
  if (!client) {
    console.error('Supabase integration: window.supabaseClient was not found.');
    return;
  }

  const state = {
    exam: null,
    attemptId: null,
    questions: [],
    index: 0,
    selected: [],
    essayAnswers: [],
    mode: null,
    busy: false
  };

  const $ = (id) => document.getElementById(id);
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));

  const asObject = (value) => {
    if (Array.isArray(value)) return value[0] || {};
    if (typeof value === 'string') {
      try { return JSON.parse(value); } catch (_) { return { value }; }
    }
    return value && typeof value === 'object' ? value : {};
  };

  const getQuestion = (row) => {
    const q = row?.questions || row?.question || row;
    const options = Array.isArray(q?.question_options) ? q.question_options : (Array.isArray(q?.options) ? q.options : []);
    return {
      id: q?.id,
      source_id: q?.source_id,
      type: q?.question_type || q?.type || 'single',
      text: q?.question_text || q?.text || '',
      options: options.slice().sort((a, b) => (a.position || 0) - (b.position || 0))
    };
  };

  async function requireUser() {
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    if (!data?.session?.user) {
      alert('يرجى تسجيل الدخول أولاً حتى يتم حفظ إجاباتك ونتيجتك.');
      const accountLink = document.querySelector('[onclick*="account"], a[href*="account"]');
      if (typeof window.showPage === 'function') window.showPage('account');
      else if (accountLink) accountLink.click();
      return false;
    }
    return true;
  }

  async function findExam(type, modelNumber) {
    const { data, error } = await client
      .from('exams')
      .select('id,exam_type,model_number,title,pass_mark')
      .eq('exam_type', type)
      .eq('model_number', modelNumber)
      .eq('is_published', true)
      .single();
    if (error) throw error;
    return data;
  }

  async function loadExamQuestions(examId) {
    const { data, error } = await client
      .from('exam_questions')
      .select('position,questions(id,source_id,question_type,question_text,question_options(id,option_label,option_text,position))')
      .eq('exam_id', examId)
      .order('position', { ascending: true });
    if (error) throw error;
    return (data || []).map(getQuestion);
  }

  async function startAttempt(examId) {
    const { data, error } = await client.rpc('start_exam', { p_exam_id: examId });
    if (error) throw error;
    const parsed = asObject(data);
    const id = typeof data === 'string' ? data :
      (parsed.attempt_id || parsed.id || parsed.start_exam || parsed.value);
    if (!id || typeof id !== 'string') throw new Error('لم يصل معرّف محاولة الاختبار من قاعدة البيانات.');
    return id;
  }

  async function saveAnswer(question, selectedIds, writtenAnswer) {
    const { error } = await client.rpc('save_exam_answer', {
      p_attempt_id: state.attemptId,
      p_question_id: question.id,
      p_selected_option_ids: selectedIds || [],
      p_written_answer: writtenAnswer ?? null
    });
    if (error) throw error;
  }

  function showHost(id) {
    const el = $(id);
    if (el) el.classList.remove('hidden');
  }
  function hideHost(id) {
    const el = $(id);
    if (el) el.classList.add('hidden');
  }

  function quizProgress() {
    const total = state.questions.length;
    return `<div class="progress"><div style="width:${total ? ((state.index + 1) / total) * 100 : 0}%"></div></div>
      <p class="notice">السؤال ${state.index + 1} من ${total}</p>`;
  }

  function renderQuizQuestion() {
    const host = $('quizrun');
    if (!host) return;
    const q = state.questions[state.index];
    if (!q) return;
    const multi = q.type === 'multiple' || q.type === 'multi';
    host.innerHTML = `
      <section class="panel">
        ${quizProgress()}
        <div class="question">
          <div class="qtitle">${esc(q.text)}</div>
          <div class="notice">${multi ? 'يمكنك اختيار أكثر من إجابة' : 'اختر إجابة واحدة'}</div>
          <div class="options">
            ${q.options.map((o, i) => {
              const active = state.selected.includes(o.id);
              const label = o.option_label || String.fromCharCode(1571 + i);
              return `<button type="button" class="opt ${active ? 'selected' : ''}" onclick="window.__examPick(${i})">
                <strong>${esc(label)}.</strong> ${esc(o.option_text)}
              </button>`;
            }).join('')}
          </div>
        </div>
        <div class="actions">
          <button class="btn" type="button" onclick="window.__examQuit()">إنهاء المحاولة</button>
          <button class="btn primary" type="button" onclick="window.__examNext()">
            ${state.index === state.questions.length - 1 ? 'تسليم الاختبار' : 'السؤال التالي'}
          </button>
        </div>
      </section>`;
  }

  window.__examPick = (optionIndex) => {
    if (state.busy) return;
    const q = state.questions[state.index];
    const option = q?.options?.[optionIndex];
    if (!option) return;
    const multi = q.type === 'multiple' || q.type === 'multi';
    if (multi) {
      state.selected = state.selected.includes(option.id)
        ? state.selected.filter(id => id !== option.id)
        : [...state.selected, option.id];
    } else {
      state.selected = [option.id];
    }
    renderQuizQuestion();
  };

  window.__examNext = async () => {
    if (state.busy) return;
    if (!state.selected.length) {
      alert('اختر إجابة قبل الانتقال للسؤال التالي.');
      return;
    }
    state.busy = true;
    try {
      const q = state.questions[state.index];
      await saveAnswer(q, state.selected, null);
      if (state.index < state.questions.length - 1) {
        state.index++;
        state.selected = [];
        renderQuizQuestion();
      } else {
        await submitCurrentExam();
      }
    } catch (error) {
      console.error(error);
      alert('تعذّر حفظ الإجابة: ' + (error.message || error));
    } finally {
      state.busy = false;
    }
  };

  async function fetchReview(attemptId) {
    const { data, error } = await client.rpc('get_exam_result', { p_attempt_id: attemptId });
    if (error) throw error;
    return asObject(data);
  }

  async function fetchAttemptScore(attemptId) {
    const { data, error } = await client.from('attempts')
      .select('score,max_score,percentage,status,submitted_at')
      .eq('id', attemptId)
      .single();
    if (error) throw error;
    return data || {};
  }

  function findReviewRows(obj) {
    if (!obj || typeof obj !== 'object') return [];
    if (Array.isArray(obj)) {
      if (obj.length && obj.some(x => x && typeof x === 'object' &&
          (x.question_text || x.question_id || x.model_answer || x.correct_option_positions))) return obj;
      for (const item of obj) {
        const found = findReviewRows(item);
        if (found.length) return found;
      }
      return [];
    }
    for (const key of ['review', 'questions', 'details', 'answers', 'results', 'items']) {
      if (obj[key]) {
        const found = findReviewRows(obj[key]);
        if (found.length) return found;
      }
    }
    return [];
  }

  async function submitCurrentExam() {
    const { data, error } = await client.rpc('submit_exam', { p_attempt_id: state.attemptId });
    if (error) throw error;
    let submitPayload = asObject(data);
    let review = submitPayload;
    try { review = await fetchReview(state.attemptId); } catch (e) {
      console.warn('Could not load detailed review via get_exam_result:', e);
    }
    const score = await fetchAttemptScore(state.attemptId);
    const rows = findReviewRows(review);
    const host = $('quizrun');
    const scoreValue = score.score ?? submitPayload.score ?? review.score;
    const maxValue = score.max_score ?? submitPayload.max_score ?? review.max_score ?? state.questions.length;
    const percentValue = score.percentage ?? submitPayload.percentage ?? review.percentage;
    const summary = `
      <section class="panel result">
        <h2>تم تسليم الاختبار بنجاح</h2>
        <p>النتيجة: <strong>${esc(scoreValue ?? '—')} / ${esc(maxValue ?? '—')}</strong></p>
        <p>النسبة: <strong>${percentValue == null ? '—' : esc(Number(percentValue).toFixed(1) + '%')}</strong></p>
        <p class="notice">تم حفظ المحاولة والنتيجة في حسابك.</p>
      </section>`;
    const reviewHtml = rows.length ? `<section class="panel"><h3>مراجعة الإجابات</h3>${
      rows.map((r, i) => `<div class="answer">
        <strong>${i + 1}. ${esc(r.question_text || r.text || state.questions[i]?.text || '')}</strong>
        ${r.is_correct == null ? '' : `<p>${r.is_correct ? 'إجابة صحيحة' : 'إجابة غير صحيحة'}</p>`}
        ${r.correct_answer || r.correct_option_text ? `<p>الإجابة الصحيحة: ${esc(r.correct_answer || r.correct_option_text)}</p>` : ''}
      </div>`).join('')
    }</section>` : '';
    host.innerHTML = summary + reviewHtml + `
      <div class="actions">
        <button class="btn primary" onclick="window.backQuizList()">العودة للنماذج</button>
        <button class="btn" onclick="window.startQuiz(${state.exam.model_number - 1}, true)">إعادة الاختبار</button>
      </div>`;
  }

  window.startQuiz = async (index, reset = false) => {
    if (state.busy) return;
    state.busy = true;
    try {
      if (!(await requireUser())) return;
      const modelNumber = Number(index) + 1;
      state.exam = await findExam('quiz', modelNumber);
      state.questions = await loadExamQuestions(state.exam.id);
      if (!state.questions.length) throw new Error('هذا النموذج لا يحتوي على أسئلة منشورة.');
      state.attemptId = await startAttempt(state.exam.id);
      state.index = 0;
      state.selected = [];
      state.mode = 'quiz';
      hideHost('quizlist');
      showHost('quizrun');
      renderQuizQuestion();
    } catch (error) {
      console.error(error);
      alert('تعذّر بدء الاختبار: ' + (error.message || error));
      if (typeof window.renderQuizList === 'function') window.renderQuizList();
    } finally {
      state.busy = false;
    }
  };

  window.__examQuit = () => {
    if (!confirm('هل تريد مغادرة الاختبار؟ لن تُحتسب هذه المحاولة كنتيجة مكتملة.')) return;
    state.attemptId = null;
    state.questions = [];
    state.exam = null;
    hideHost('quizrun');
    showHost('quizlist');
    if (typeof window.renderQuizList === 'function') window.renderQuizList();
  };

  window.quitQuiz = window.__examQuit;
  window.backQuizList = () => {
    hideHost('quizrun');
    showHost('quizlist');
    if (typeof window.renderQuizList === 'function') window.renderQuizList();
  };

  function renderEssayForm() {
    const host = $('essayrun');
    if (!host) return;
    host.innerHTML = `
      <section class="panel">
        <h2>${esc(state.exam?.title || `النموذج المقالي ${state.exam?.model_number || ''}`)}</h2>
        <p class="notice">أجب عن جميع الأسئلة، ثم اضغط تسليم. ستظهر الإجابات النموذجية بعد التسليم.</p>
        ${state.questions.map((q, i) => `
          <div class="question">
            <div class="qtitle">${i + 1}. ${esc(q.text)}</div>
            <textarea id="essay-answer-${i}" rows="4" placeholder="اكتب إجابتك هنا..." style="width:100%;box-sizing:border-box"></textarea>
          </div>`).join('')}
        <div class="actions">
          <button class="btn" type="button" onclick="window.backEssayList()">العودة للنماذج</button>
          <button class="btn primary" type="button" onclick="window.__submitEssayOnline()">تسليم الإجابات</button>
        </div>
      </section>`;
  }

  window.startEssay = async (index) => {
    if (state.busy) return;
    state.busy = true;
    try {
      if (!(await requireUser())) return;
      state.exam = await findExam('essay', Number(index) + 1);
      state.questions = await loadExamQuestions(state.exam.id);
      if (!state.questions.length) throw new Error('هذا النموذج لا يحتوي على أسئلة منشورة.');
      state.attemptId = await startAttempt(state.exam.id);
      state.mode = 'essay';
      hideHost('essaylist');
      showHost('essayrun');
      renderEssayForm();
    } catch (error) {
      console.error(error);
      alert('تعذّر بدء النموذج المقالي: ' + (error.message || error));
    } finally {
      state.busy = false;
    }
  };

  window.__submitEssayOnline = async () => {
    if (state.busy) return;
    const answers = state.questions.map((q, i) => ($(`essay-answer-${i}`)?.value || '').trim());
    const missing = answers.findIndex(answer => !answer);
    if (missing !== -1) {
      alert(`يرجى الإجابة عن السؤال رقم ${missing + 1} قبل التسليم.`);
      $(`essay-answer-${missing}`)?.focus();
      return;
    }
    state.busy = true;
    try {
      for (let i = 0; i < state.questions.length; i++) {
        await saveAnswer(state.questions[i], [], answers[i]);
      }
      const { data, error } = await client.rpc('submit_exam', { p_attempt_id: state.attemptId });
      if (error) throw error;
      let review = asObject(data);
      try { review = await fetchReview(state.attemptId); } catch (e) {
        console.warn('Could not load essay review:', e);
      }
      const rows = findReviewRows(review);
      const host = $('essayrun');
      const modelAnswerFor = (q, i) => {
        const row = rows.find(r => r.question_id === q.id) || rows[i] || {};
        if (row.model_answer || row.answer_model || row.expected_answer) {
          return row.model_answer || row.answer_model || row.expected_answer;
        }
        try {
          const embedded = (typeof essayModels !== 'undefined' ? essayModels : window.essayModels)?.[state.exam.model_number - 1]?.[i];
          return embedded?.a || embedded?.answer || 'الإجابة النموذجية غير متاحة للعرض.';
        } catch (_) {
          return 'الإجابة النموذجية غير متاحة للعرض.';
        }
      };
      host.innerHTML = `
        <section class="panel result">
          <h2>تم تسليم النموذج المقالي بنجاح</h2>
          <p>تم حفظ إجاباتك في حسابك.</p>
          <p class="notice">النموذج المقالي للمراجعة الذاتية، ولا تُحتسب له علامة آلية.</p>
        </section>
        <section class="panel">
          <h3>إجاباتك والإجابات النموذجية</h3>
          ${state.questions.map((q, i) => `
            <div class="answer">
              <strong>${i + 1}. ${esc(q.text)}</strong>
              <p><strong>إجابتك:</strong></p>
              <p>${esc(answers[i]).replace(/\n/g, '<br>')}</p>
              <p><strong>الإجابة النموذجية:</strong></p>
              <p>${esc(modelAnswerFor(q, i)).replace(/\n/g, '<br>')}</p>
            </div>`).join('')}
        </section>
        <div class="actions"><button class="btn primary" onclick="window.backEssayList()">العودة للنماذج</button></div>`;
    } catch (error) {
      console.error(error);
      alert('تعذّر تسليم النموذج: ' + (error.message || error));
    } finally {
      state.busy = false;
    }
  };

  window.submitEssay = window.__submitEssayOnline;
  window.backEssayList = () => {
    hideHost('essayrun');
    showHost('essaylist');
    if (typeof window.renderEssayList === 'function') window.renderEssayList();
  };

  console.info('Supabase exam integration loaded successfully.');
})();