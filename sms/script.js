const API_KEY = 'sk-2b10f24rk0txskonmdeqgb2otda7if3s';
const ROUTE = 'https://smsapiph.onrender.com/api/v1/send/sms';
const HEALTH_ROUTE = 'https://smsapiph.onrender.com/api/health';
const API_KEY = 'YOUR_API_KEY';
const SMS_LIMIT = 160;
const MAX_LOG_ENTRIES = 20;
const RECIPIENT_PATTERN = /^\+639\d{9}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const CHANNELS = [
  { id: 'sms', label: 'SMS', description: 'Primary delivery through the SMS API' },
  { id: 'email', label: 'Email', description: 'Sent to the fallback email address' },
  { id: 'push', label: 'Push', description: 'Last resort, sent as a push notification' },
];

const STATUS_LABELS = {
  idle: 'Waiting',
  sending: 'Trying…',
  sent: 'Delivered',
  failed: 'Failed',
  skipped: 'Skipped',
};

const state = {
  sending: false,
  steps: Object.fromEntries(CHANNELS.map((channel) => [channel.id, 'idle'])),
  failures: { sms: false, email: false, push: false },
  log: [],
};

const els = {
  form: document.getElementById('sms-form'),
  recipient: document.getElementById('recipient'),
  recipientError: document.getElementById('recipient-error'),
  message: document.getElementById('message'),
  messageError: document.getElementById('message-error'),
  counter: document.getElementById('message-counter'),
  email: document.getElementById('fallback-email'),
  emailError: document.getElementById('email-error'),
  submit: document.getElementById('submit-btn'),
  chain: document.getElementById('chain'),
  payload: document.getElementById('payload'),
  log: document.getElementById('log'),
  downloadRequest: document.getElementById('download-request'),
  downloadLog: document.getElementById('download-log'),
  failToggles: document.querySelectorAll('input[name="fail"]'),
};

/* Simulated providers. In a real app, the SMS step calls the API from your
   server, and the email and push steps call their own services. */
function mockProvider(label, shouldFail) {
  return new Promise((resolve, reject) => {
    const delay = 700 + Math.random() * 600;
    setTimeout(() => {
      if (shouldFail) {
        reject(new Error(`${label} gateway returned 503`));
      } else {
        resolve({ id: `${label.toLowerCase()}_${Math.random().toString(36).slice(2, 10)}` });
      }
    }, delay);
  });
}

const PROVIDERS = {
  sms: async (values) => {
    const healthResponse = await fetch(HEALTH_ROUTE, { method: 'GET' });
    if (!healthResponse.ok) {
      throw new Error(`SMS API health check returned ${healthResponse.status}`);
    }

    const response = await fetch(ROUTE, {
      method: 'POST',
      headers: {
        'x-api-key': API_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        recipient: values.recipient,
        message: values.message,
      }),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(`SMS API returned ${response.status}${detail ? `: ${detail}` : ''}`);
    }

    // Accept an empty success response as well as JSON containing an id.
    const contentType = response.headers.get('content-type') || '';
    const data = contentType.includes('application/json')
      ? await response.json()
      : {};

    return { id: data.id || 'accepted' };
  },
  email: (values) => {
    if (!values.fallbackEmail) {
      return Promise.reject(new Error('no fallback email was provided'));
    }
    return mockProvider('Email', state.failures.email);
  },
  push: () => mockProvider('Push', state.failures.push),
};

/* Helpers */
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function readForm() {
  return {
    recipient: els.recipient.value.replace(/[\s-]/g, ''),
    message: els.message.value.trim(),
    fallbackEmail: els.email.value.trim(),
  };
}

function validate(values) {
  const errors = {};
  if (!RECIPIENT_PATTERN.test(values.recipient)) {
    errors.recipient = 'Enter a number like +639264482952.';
  }
  if (!values.message) {
    errors.message = 'Write a message to send.';
  }
  if (values.fallbackEmail && !EMAIL_PATTERN.test(values.fallbackEmail)) {
    errors.fallbackEmail = 'Enter a valid email, or leave it blank.';
  }
  return errors;
}

function setFieldError(errorNode, input, text) {
  errorNode.textContent = text ?? '';
  input.setAttribute('aria-invalid', text ? 'true' : 'false');
}

function showErrors(errors) {
  setFieldError(els.recipientError, els.recipient, errors.recipient);
  setFieldError(els.messageError, els.message, errors.message);
  setFieldError(els.emailError, els.email, errors.fallbackEmail);
}

/* Rendering */
function updateCounter() {
  els.counter.textContent = `${els.message.value.length}/${SMS_LIMIT} characters`;
}

function renderPayload(values) {
  const body = JSON.stringify({ recipient: values.recipient, message: values.message }, null, 2);
  els.payload.textContent = [
    `POST ${ROUTE}`,
    'x-api-key: YOUR_API_KEY',
    'Content-Type: application/json',
    '',
    body,
  ].join('\n');
}

function renderChain() {
  els.chain.innerHTML = CHANNELS.map((channel) => {
    const status = state.steps[channel.id];
    return `
      <li class="step" data-status="${status}">
        <span class="step__marker" aria-hidden="true"></span>
        <div class="step__text">
          <span class="step__name">${channel.label}</span>
          <span class="step__desc">${channel.description}</span>
        </div>
        <span class="step__status">${STATUS_LABELS[status]}</span>
      </li>`;
  }).join('');
}

function renderLog() {
  els.downloadLog.disabled = state.log.length === 0;
  if (state.log.length === 0) {
    els.log.replaceChildren(el('li', 'log__empty', 'Nothing sent yet.'));
    return;
  }
  const items = state.log.map((entry) => {
    const item = el('li', `log__item log__item--${entry.type}`);
    item.append(el('span', 'log__time', entry.time), el('span', 'log__text', entry.text));
    return item;
  });
  els.log.replaceChildren(...items);
}

function addLog(text, type = 'info') {
  const time = new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  state.log = [{ time, text, type }, ...state.log].slice(0, MAX_LOG_ENTRIES);
  renderLog();
}

function setStep(id, status) {
  state.steps[id] = status;
  renderChain();
}

function resetSteps() {
  CHANNELS.forEach((channel) => {
    state.steps[channel.id] = 'idle';
  });
  renderChain();
}

function markRemainingSkipped(fromIndex) {
  CHANNELS.slice(fromIndex).forEach((channel) => {
    state.steps[channel.id] = 'skipped';
  });
  renderChain();
}

/* Fallback logic: try each channel in order, stop at the first success */
async function runFallbackChain(values) {
  for (const [index, channel] of CHANNELS.entries()) {
    setStep(channel.id, 'sending');
    addLog(`Trying ${channel.label}…`);

    try {
      const result = await PROVIDERS[channel.id](values);
      setStep(channel.id, 'sent');
      addLog(`${channel.label} accepted the message (${result.id})`, 'success');
      markRemainingSkipped(index + 1);
      return { ok: true, channel: channel.label };
    } catch (error) {
      setStep(channel.id, 'failed');
      addLog(`${channel.label} failed: ${error.message}`, 'error');
    }
  }
  return { ok: false };
}

function setSending(isSending) {
  state.sending = isSending;
  els.submit.disabled = isSending;
  els.submit.textContent = isSending ? 'Sending…' : 'Send test';
  els.form.setAttribute('aria-busy', String(isSending));
}

/* Downloads */
function buildLogText() {
  return state.log
    .slice()
    .reverse()
    .map((entry) => `[${entry.time}] ${entry.type.toUpperCase()}: ${entry.text}`)
    .join('\n');
}

function saveTextFile(filename, content) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = el('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function handleDownloadRequest() {
  saveTextFile('sms-request.http', els.payload.textContent);
}

function handleDownloadLog() {
  if (state.log.length === 0) return;
  saveTextFile('activity-log.txt', `${buildLogText()}\n`);
}

/* Event handlers */
async function handleSubmit(event) {
  event.preventDefault();
  if (state.sending) return;

  const values = readForm();
  const errors = validate(values);
  showErrors(errors);

  if (Object.keys(errors).length > 0) {
    els.form.querySelector('[aria-invalid="true"]')?.focus();
    return;
  }

  setSending(true);
  resetSteps();
  renderPayload(values);
  addLog(`Sending test message to ${values.recipient}`);

  const result = await runFallbackChain(values);

  if (result.ok) {
    addLog(`Delivered via ${result.channel}`, 'success');
  } else {
    addLog('All three channels failed. The message was not delivered.', 'error');
  }
  setSending(false);
}

function handleFailToggle(event) {
  const { value, checked } = event.target;
  state.failures[value] = checked;
}

function init() {
  els.form.addEventListener('submit', handleSubmit);
  els.form.addEventListener('input', () => renderPayload(readForm()));
  els.message.addEventListener('input', updateCounter);
  els.downloadRequest.addEventListener('click', handleDownloadRequest);
  els.downloadLog.addEventListener('click', handleDownloadLog);
  els.failToggles.forEach((toggle) => {
    toggle.addEventListener('change', handleFailToggle);
  });

  updateCounter();
  renderChain();
  renderPayload(readForm());
  renderLog();
}

init();




