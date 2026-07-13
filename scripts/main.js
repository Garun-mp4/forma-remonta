(() => {
  'use strict';

  const $ = (selector, context = document) => context.querySelector(selector);
  const $$ = (selector, context = document) => [...context.querySelectorAll(selector)];

  const safeSession = {
    get(key) {
      try { return window.sessionStorage.getItem(key); } catch (_error) { return null; }
    },
    set(key, value) {
      try { window.sessionStorage.setItem(key, value); } catch (_error) { /* Storage can be blocked in restricted contexts. */ }
    },
  };

  const track = (eventName, params = {}) => {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({ event: eventName, ...params });
  };
  window.formaTrack = track;

  const initAnalyticsLinks = () => {
    $$('[data-analytics]').forEach((element) => {
      element.addEventListener('click', () => track(element.dataset.analytics, { link_text: element.textContent.trim() }));
    });
  };

  const initYear = () => {
    $$('[data-year]').forEach((node) => { node.textContent = new Date().getFullYear(); });
  };

  const initHeader = () => {
    const header = $('[data-header]');
    const toggle = $('[data-menu-toggle]');
    const menu = $('[data-mobile-menu]');
    if (!header) return;

    const updateHeader = () => header.classList.toggle('is-scrolled', window.scrollY > 12);
    updateHeader();
    window.addEventListener('scroll', updateHeader, { passive: true });

    if (!toggle || !menu) return;

    const backgroundTargets = $$('[data-header] .brand, [data-header] .desktop-nav, [data-header] .header-actions, main, footer, .mobile-actions');
    let scrollPosition = 0;

    const setBackgroundInert = (isInert) => {
      backgroundTargets.forEach((element) => { element.inert = isInert; });
    };

    const closeMenu = ({ restoreFocus = false } = {}) => {
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-label', 'Открыть меню');
      menu.hidden = true;
      document.body.classList.remove('menu-open');
      document.body.style.top = '';
      setBackgroundInert(false);
      window.scrollTo(0, scrollPosition);
      if (restoreFocus) toggle.focus();
    };

    const openMenu = () => {
      scrollPosition = window.scrollY;
      toggle.setAttribute('aria-expanded', 'true');
      toggle.setAttribute('aria-label', 'Закрыть меню');
      menu.hidden = false;
      document.body.style.top = `-${scrollPosition}px`;
      document.body.classList.add('menu-open');
      setBackgroundInert(true);
      const firstLink = $('a', menu);
      if (firstLink) firstLink.focus();
    };

    toggle.addEventListener('click', () => {
      toggle.getAttribute('aria-expanded') === 'true' ? closeMenu() : openMenu();
    });
    $$('a', menu).forEach((link) => link.addEventListener('click', () => closeMenu()));
    document.addEventListener('keydown', (event) => {
      if (toggle.getAttribute('aria-expanded') !== 'true') return;

      if (event.key === 'Escape') {
        closeMenu({ restoreFocus: true });
        return;
      }

      if (event.key === 'Tab') {
        const focusable = [toggle, ...$$('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])', menu)]
          .filter((element) => !element.hidden);
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    });
    window.addEventListener('resize', () => {
      if (window.innerWidth > 1180 && !menu.hidden) closeMenu({ restoreFocus: false });
    });
  };

  const initComparison = () => {
    const comparison = $('[data-comparison]');
    if (!comparison) return;
    const range = $('[data-comparison-range]', comparison);
    const layer = $('[data-before-layer]', comparison);
    const handle = $('[data-comparison-handle]', comparison);
    const update = () => {
      const value = `${range.value}%`;
      layer.style.width = value;
      handle.style.left = value;
    };
    range.addEventListener('input', update);
    range.addEventListener('change', () => track('before_after_interaction', { position: Number(range.value) }));
    update();
  };

  const collectUtm = () => {
    const params = new URLSearchParams(window.location.search);
    const keys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'yclid', 'gclid'];
    const stored = {};
    keys.forEach((key) => {
      const value = params.get(key);
      if (value) safeSession.set(`forma_${key}`, value);
      stored[key] = value || safeSession.get(`forma_${key}`) || '';
    });
    return stored;
  };

  const formatMoney = (value) => new Intl.NumberFormat('ru-RU', {
    style: 'currency', currency: 'RUB', maximumFractionDigits: 0,
  }).format(value);

  const initQuiz = () => {
    const quiz = $('[data-quiz]');
    if (!quiz) return;

    const steps = $$('[data-quiz-step]', quiz);
    const back = $('[data-quiz-back]', quiz);
    const next = $('[data-quiz-next]', quiz);
    const footer = $('[data-quiz-footer]', quiz);
    const currentLabel = $('[data-current-step]', quiz);
    const progress = $('[data-progress]', quiz);
    const hint = $('[data-quiz-hint]', quiz);
    const estimate = $('[data-estimate]', quiz);
    let current = 1;

    const activeStep = () => steps.find((step) => Number(step.dataset.quizStep) === current);
    const selectedInStep = () => $('input[type="radio"]:checked', activeStep());

    const updateEstimate = () => {
      const areaInput = $('input[name="areaRange"]:checked', quiz);
      const repairInput = $('input[name="repairType"]:checked', quiz);
      if (!areaInput || !repairInput || !estimate) return;
      const area = Number(areaInput.dataset.area || 0);
      const rate = Number(repairInput.dataset.rate || 0);
      if (!rate) {
        estimate.textContent = 'Индивидуальный расчёт после осмотра';
        return;
      }
      if (repairInput.value === 'Пока не определился') {
        estimate.textContent = `${formatMoney(area * 18000)}–${formatMoney(area * 30000)}`;
        return;
      }
      const base = area * rate;
      estimate.textContent = `${formatMoney(Math.round(base * 0.9 / 10000) * 10000)}–${formatMoney(Math.round(base * 1.15 / 10000) * 10000)}`;
    };

    const render = () => {
      steps.forEach((step) => {
        const isActive = Number(step.dataset.quizStep) === current;
        step.hidden = !isActive;
        step.classList.toggle('is-active', isActive);
      });
      currentLabel.textContent = String(current);
      progress.style.width = `${(current / steps.length) * 100}%`;
      back.hidden = current === 1;
      footer.hidden = current === steps.length;
      if (current < steps.length) {
        next.disabled = !selectedInStep();
        hint.textContent = next.disabled ? 'Выберите один вариант, чтобы продолжить' : 'Готово — можно продолжить';
      }
      if (current === steps.length) updateEstimate();
    };

    quiz.addEventListener('change', (event) => {
      if (!event.target.matches('input[type="radio"]')) return;
      next.disabled = false;
      hint.textContent = 'Готово — можно продолжить';
    });

    next.addEventListener('click', () => {
      if (!selectedInStep()) return;
      track('quiz_step_completed', { step: current, answer: selectedInStep().value });
      current = Math.min(steps.length, current + 1);
      render();
      activeStep().focus({ preventScroll: true });
    });

    back.addEventListener('click', () => {
      current = Math.max(1, current - 1);
      render();
    });

    render();
  };

  const getRadioGroupValue = (form, name) => {
    const checked = form.querySelector(`input[type="radio"][name="${CSS.escape(name)}"]:checked`);
    return checked ? checked.value : '';
  };

  const setFieldError = (form, field, message) => {
    field.setAttribute('aria-invalid', message ? 'true' : 'false');
    const error = form.querySelector(`[data-error-for="${CSS.escape(field.name)}"]`);
    if (error) error.textContent = message;
  };

  const validateForm = (form) => {
    let valid = true;
    const handledRadioNames = new Set();

    $$('[required]', form).forEach((field) => {
      if (field.disabled) return;
      if (field.type === 'radio') {
        if (handledRadioNames.has(field.name)) return;
        handledRadioNames.add(field.name);
        if (!getRadioGroupValue(form, field.name)) valid = false;
        return;
      }

      let message = '';
      if (field.type === 'checkbox' && !field.checked) message = 'Необходимо согласие';
      else if (!String(field.value || '').trim()) message = 'Заполните поле';
      else if (field.name === 'name' && String(field.value).trim().length < 2) message = 'Укажите имя полностью';
      else if (field.name === 'phone' && String(field.value).replace(/\D/g, '').length < 10) message = 'Проверьте номер телефона';
      else if (field.name === 'area' && (Number(field.value) < 10 || Number(field.value) > 500)) message = 'Укажите площадь от 10 до 500 м²';

      if (message) valid = false;
      setFieldError(form, field, message);
    });

    return valid;
  };

  const serializeForm = (form) => {
    const formData = new FormData(form);
    const payload = {};
    formData.forEach((value, key) => {
      if (key === 'consent') payload[key] = true;
      else payload[key] = typeof value === 'string' ? value.trim() : value;
    });
    payload.formName = form.dataset.formName || 'lead-form';
    payload.submittedAt = new Date().toISOString();
    payload.pageUrl = window.location.href;
    payload.pageTitle = document.title;
    payload.utm = collectUtm();
    payload.userTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    return payload;
  };

  const showStatus = (form, type, message) => {
    const status = $('[data-form-status]', form);
    if (!status) return;
    status.className = `form-status is-visible is-${type}${status.classList.contains('form-status--light') ? ' form-status--light' : ''}`;
    status.textContent = message;
  };

  const initForms = () => {
    $$('[data-lead-form]').forEach((form) => {
      $$('[data-error-for]', form).forEach((error, index) => {
        if (!error.id) error.id = `${form.dataset.formName || 'form'}-${error.dataset.errorFor}-error-${index}`;
        const field = form.querySelector(`[name="${CSS.escape(error.dataset.errorFor)}"]`);
        if (field) {
          const describedBy = new Set((field.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean));
          describedBy.add(error.id);
          field.setAttribute('aria-describedby', [...describedBy].join(' '));
        }
      });

      $$('input, select, textarea', form).forEach((field) => {
        field.addEventListener('input', () => {
          if (field.name) setFieldError(form, field, '');
        });
      });

      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (form.dataset.submitting === 'true') return;
        if (!validateForm(form)) {
          showStatus(form, 'error', 'Проверьте обязательные поля — часть данных заполнена неверно.');
          const invalid = $('[aria-invalid="true"]', form);
          if (invalid) invalid.focus();
          track('form_validation_error', { form_name: form.dataset.formName });
          return;
        }

        const payload = serializeForm(form);
        if (payload.website) return;

        form.dataset.submitting = 'true';
        form.classList.add('is-loading');
        const submit = $('button[type="submit"]', form);
        if (submit) submit.disabled = true;
        showStatus(form, 'success', 'Отправляем заявку…');
        track('form_submit_attempt', { form_name: payload.formName });

        try {
          const response = await fetch('/api/send-lead', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          const result = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(result.message || 'Сервис временно недоступен');

          showStatus(form, 'success', result.message || 'Спасибо. Заявка отправлена. Специалист свяжется с вами в рабочее время.');
          track('form_submit_success', { form_name: payload.formName });
          form.reset();
        } catch (error) {
          showStatus(form, 'error', 'Не удалось отправить заявку. Данные сохранены в полях — попробуйте ещё раз или свяжитесь с нами удобным способом.');
          track('form_submit_error', { form_name: payload.formName, error: String(error.message || error) });
        } finally {
          form.dataset.submitting = 'false';
          form.classList.remove('is-loading');
          if (submit) submit.disabled = false;
        }
      });
    });
  };

  const initSectionViews = () => {
    if (!('IntersectionObserver' in window)) return;
    const observed = [
      ['#portfolio', 'portfolio_view'],
      ['#calculator', 'calculator_view'],
      ['#cost', 'pricing_view'],
      ['#process', 'process_view'],
      ['#final-form', 'final_form_view'],
    ];
    const seen = new Set();
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting || seen.has(entry.target.id)) return;
        seen.add(entry.target.id);
        const event = observed.find(([selector]) => selector === `#${entry.target.id}`)?.[1];
        if (event) track(event);
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.35 });
    observed.forEach(([selector]) => {
      const element = $(selector);
      if (element) observer.observe(element);
    });
  };

  collectUtm();
  initYear();
  initHeader();
  initComparison();
  initQuiz();
  initForms();
  initAnalyticsLinks();
  initSectionViews();
})();
