import {dateTime, localDate, organize, signature} from './organize.js';

const $ = id => document.getElementById(id);
const storageKey = 'parent-group-assistant-v1';
const defaults = {alerts:true, lead:60, review:'19:00', system:false};
let saved;
try { saved = JSON.parse(localStorage.getItem(storageKey)); } catch { saved = null; }
let state = {...{imports:[], tasks:[], seen:[]}, ...saved, settings:{...defaults,...saved?.settings}};
let editing;
let toastTimer;
let reading = false;
let ocrScript;
let registration;
const dateLabel = new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric',weekday:'long'});

function node(tag, value, className) {
  const result = document.createElement(tag);
  if (value != null) result.textContent = value;
  if (className) result.className = className;
  return result;
}

function commit(next) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
    state = next;
    render();
    return true;
  } catch {
    toast('保存失败，请检查浏览器存储空间。');
    return false;
  }
}

function toast(message) {
  clearTimeout(toastTimer);
  $('toast').textContent = message;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3500);
}

function empty(title, description) {
  const box = node('div', null, 'card empty');
  box.append(node('h3',title),node('p',description));
  return box;
}

function selectTab(tab) {
  for (const control of document.querySelectorAll('[data-tab]')) {
    const selected = control.dataset.tab === tab;
    $(control.dataset.tab).hidden = !selected;
    if (selected) control.setAttribute('aria-current','page');
    else control.removeAttribute('aria-current');
  }
  window.scrollTo(0,0);
}

function card(task) {
  const today = localDate();
  const dateType = /活动|课程变动/.test(task.category) && !/截止|最迟|前提交|前报名/.test(task.source) ? '安排' : '截止';
  const deadline = task.day ? dateType + ' ' + task.day + (task.time ? ' ' + task.time : ' · 时间待核对') : dateType + '待核对';
  const late = !task.done && task.day &&
    (task.day < today || (task.time && dateTime(task.day,task.time) <= new Date()));
  const box = node('article',null,'card');
  const top = node('div',null,'task-top');
  const toggle = node('button',task.done ? '✓' : '○','toggle');
  toggle.setAttribute('aria-label',task.done ? '标记为待完成' : '标记为已完成');
  toggle.setAttribute('aria-pressed',String(task.done));
  toggle.onclick = () => commit({...state,tasks:state.tasks.map(item =>
    item.id === task.id ? {...item,done:!item.done} : item)});
  const info = node('div');
  const meta = node('p',null,'task-meta');
  meta.append(node('span',task.category,'category'),node('span',deadline,late ? 'deadline late' : 'deadline'));
  info.append(meta,node('h3',task.title));
  top.append(toggle,info);
  const bottom = node('div',null,'task-foot');
  const source = node('details');
  const imported = state.imports.find(item => item.id === task.importId);
  source.append(node('summary','查看原文'),
    node('p',task.source,'source'));
  if (imported) source.append(node('p','通知日期 ' + imported.reference + ' · 导入日期 ' + imported.day));
  const edit = node('button','编辑','quiet');
  edit.onclick = () => {
    editing = task.id;
    $('edit-title').value = task.title;
    $('edit-deadline').value = task.day;
    $('edit-time').value = task.time;
    $('edit-status').textContent = '';
    $('edit-dialog').showModal();
  };
  bottom.append(source,edit);
  box.append(top,bottom);
  return box;
}

function sorted(tasks) {
  return [...tasks].sort((a,b) =>
    (a.day || '9999').localeCompare(b.day || '9999') || a.time.localeCompare(b.time));
}

function render() {
  const now = new Date();
  const day = localDate(now);
  const active = sorted(state.tasks.filter(task => !task.done));
  const filter = $('task-filter').value;
  const shown = filter === 'active' ? active :
    sorted(filter === 'done' ? state.tasks.filter(task => task.done) : state.tasks);
  const brief = active.filter(task => task.imported === day || (task.day && task.day <= day));
  $('today').textContent = dateLabel.format(now);
  $('overview').textContent = state.tasks.length ? active.length + ' 项待完成' : '把老师通知整理成待办。';
  $('brief').replaceChildren(...(brief.length ? brief.map(card) : [
    empty('今天暂无待处理事项','导入老师通知后，今天新增和到期的待办会出现在这里。')
  ]));
  $('task-list').replaceChildren(...(shown.length ? shown.map(card) : [
    empty('暂无事项','可切换筛选或导入新的通知。')
  ]));
  const history = [...state.imports].reverse().map(item => {
    const box = node('article',null,'card');
    const detail = node('details');
    detail.append(node('summary','查看完整原文'),node('p',item.text,'source'));
    box.append(node('h3',item.day + ' · ' + item.count + ' 项新增待办'),
      node('p','通知日期 ' + item.reference,'hint'),detail);
    return box;
  });
  $('history-list').replaceChildren(...(history.length ? history : [
    empty('暂无导入记录','首次导入后可在这里核对原文。')
  ]));
  $('alerts').checked = state.settings.alerts;
  $('lead').value = state.settings.lead;
  $('review').value = state.settings.review;
  $('system-status').textContent = state.settings.system ? '系统通知已启用。' : '';
}

function importNotice(raw, reference) {
  const text = raw.trim();
  if (!text) return {message:'请先粘贴内容或导入文件。'};
  if (!reference || Number.isNaN(dateTime(reference,'12:00').getTime())) {
    return {message:'请选择有效的通知日期。'};
  }
  const ref = dateTime(reference,'12:00');
  const imports = state.imports;
  if (imports.some(item => item.reference === reference && signature(item.text) === signature(text))) {
    return {message:'这条通知当天已导入。'};
  }
  const seen = new Set(state.tasks.map(task => signature(task.source) + '|' + task.day));
  const id = crypto.randomUUID();
  const day = localDate();
  const tasks = organize(text,ref).filter(task => {
    const key = signature(task.source) + '|' + task.day;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map(task => ({...task,id:crypto.randomUUID(),importId:id,imported:day,done:false}));
  if (!commit({...state,imports:[...imports,{id,text,day,reference,count:tasks.length}],
    tasks:[...state.tasks,...tasks]})) return {message:'保存失败。'};
  return {ok:true,message:'已保存，新增 ' + tasks.length + ' 项待办。'};
}

document.querySelectorAll('[data-tab]').forEach(control =>
  control.addEventListener('click', () => selectTab(control.dataset.tab)));
document.querySelectorAll('[data-close]').forEach(control =>
  control.addEventListener('click', () => $(control.dataset.close).close()));
$('open-import').onclick = () => {
  $('notice-date').value ||= localDate();
  $('import-dialog').showModal();
};
$('task-filter').onchange = render;
$('demo').onclick = () => {
  const result = importNotice('【演示】语文：背诵第 12 课，明天上午8:30前提交。\n【演示】体育：明天请带跳绳。\n【演示】周五亲子活动报名，截止时间待老师确认。',localDate());
  toast(result.message);
};
$('import-form').onsubmit = event => {
  event.preventDefault();
  if (reading) return;
  const result = importNotice($('notice-text').value,$('notice-date').value);
  $('import-status').textContent = result.message;
  if (!result.ok) return;
  $('import-form').reset();
  $('import-status').textContent = '';
  $('import-dialog').close();
  selectTab('daily');
  toast(result.message);
  checkReminders();
};
$('edit-form').onsubmit = event => {
  event.preventDefault();
  const title = $('edit-title').value.trim();
  const day = $('edit-deadline').value;
  const time = $('edit-time').value;
  if (!title || (!day && time)) {
    $('edit-status').textContent = '请填写事项，有截止时间时也要填写日期。';
    return;
  }
  if (commit({...state,tasks:state.tasks.map(task =>
    task.id === editing ? {...task,title,day,time} : task)})) $('edit-dialog').close();
};

function loadOcr() {
  ocrScript ||= new Promise((resolve,reject) => {
    const script = node('script');
    script.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
    script.crossOrigin = 'anonymous';
    const timeout = setTimeout(() => {
      script.remove();
      reject(new Error('OCR load timed out'));
    }, 20000);
    script.onload = () => {
      clearTimeout(timeout);
      if (globalThis.Tesseract) resolve(globalThis.Tesseract);
      else reject(new Error('OCR missing'));
    };
    script.onerror = () => {
      clearTimeout(timeout);
      script.remove();
      reject(new Error('OCR unavailable'));
    };
    document.head.append(script);
  }).catch(error => {
    ocrScript = undefined;
    throw error;
  });
  return ocrScript;
}

async function readImage(file, worker) {
  return (await worker.recognize(file)).data.text.trim();
}

$('notice-files').onchange = async event => {
  if (reading) return;
  const files = [...event.target.files].slice(0,8);
  const feedback = $('import-status');
  const field = $('notice-text');
  const failed = [];
  let worker;
  reading = true;
  $('submit-import').disabled = true;
  $('notice-files').disabled = true;
  try {
    for (const file of files) {
      feedback.textContent = '读取中 · ' + file.name;
      try {
        let text = '';
        if (file.size > 12 * 1024 * 1024) throw new Error('文件超过 12 MB');
        if (/\.txt$/i.test(file.name) || file.type === 'text/plain') {
          const bytes = await file.arrayBuffer();
          try { text = new TextDecoder('utf-8',{fatal:true}).decode(bytes); }
          catch { text = new TextDecoder('gb18030',{fatal:true}).decode(bytes); }
        } else if (/^image\/(png|jpeg|webp)$/.test(file.type)) {
          const engine = await loadOcr();
          worker ||= await engine.createWorker('chi_sim+eng',1,{
            workerPath:'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js',
            corePath:'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1',
            logger: status => {
              if (status.status === 'recognizing text') {
                feedback.textContent = '识别中 · ' + file.name + ' · ' + Math.round(status.progress * 100) + '%';
              }
            },
          });
          text = await readImage(file,worker);
        }
        if (!text.trim()) throw new Error('没有读到文字');
        const combined = [field.value.trim(),text.trim()].filter(Boolean).join('\n');
        field.value = combined.slice(0,30000);
        if (combined.length > 30000) failed.push(file.name + ' · 已截至 3 万字');
      } catch (error) {
        failed.push(file.name + ' · ' + (error.message === '文件超过 12 MB' ? error.message : '读取失败'));
      }
    }
    feedback.textContent = failed.length ? failed.join('、') + '。可粘贴文字补充。' :
      '读取完成。请核对原文和通知日期。';
  } finally {
    reading = false;
    event.target.value = '';
    $('submit-import').disabled = false;
    $('notice-files').disabled = false;
    await worker?.terminate().catch(() => {});
  }
};

function settings(patch) {
  return commit({...state,settings:{...state.settings,...patch}});
}
$('alerts').onchange = event => settings({alerts:event.target.checked});
$('review').onchange = event => settings({review:event.target.value || defaults.review});
$('lead').onchange = event => settings({lead:Number(event.target.value)});
$('clear-data').onclick = () => {
  if (confirm('清空本机所有导入记录和待办？')) {
    if (commit({...state,imports:[],tasks:[],seen:[]})) toast('本机记录已清空。');
  }
};
$('test-notification').onclick = async () => {
  const feedback = $('system-status');
  if (!('Notification' in window) || !registration) {
    feedback.textContent = '当前浏览器无法使用系统通知。iPhone 请先在 Safari 添加到主屏幕。';
    return;
  }
  try {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      feedback.textContent = '系统通知未授权。可到系统设置检查通知权限。';
      return;
    }
    await registration.showNotification('家长助手 · 通知测试',{
      body:'手机已收到测试通知。',icon:'./icon-192.png',tag:'parent-test'
    });
    if (settings({system:true})) feedback.textContent = '测试通知已发送，请查看手机通知栏。';
  } catch { feedback.textContent = '测试通知发送失败，请检查浏览器权限。'; }
};

function checkReminders() {
  const now = new Date();
  const day = localDate(now);
  const active = state.tasks.filter(task => !task.done);
  const due = [];
  for (const task of active) {
    const urgent = 'urgent|' + task.id;
    if (task.urgent && task.imported === day && !state.seen.includes(urgent)) {
      due.push({key:urgent,text:'重要通知 · ' + task.title});
    }
    if (!task.day || !task.time) continue;
    const target = dateTime(task.day,task.time).getTime();
    const until = target - now.getTime();
    if (until < -86400000 || until > state.settings.lead * 60000) continue;
    const key = [task.id,task.day,task.time,state.settings.lead].join('|');
    if (!state.seen.includes(key)) due.push({key,text:task.title});
  }
  if (active.length && now >= dateTime(day,state.settings.review) && !state.seen.includes(day)) {
    due.push({key:day,text:'今天还有 ' + active.length + ' 项待办未完成。'});
  }
  if (!due.length) return;
  const openDialog = document.querySelector('dialog[open]');
  const foreground = state.settings.alerts && !document.hidden && !openDialog;
  const system = state.settings.system && registration && window.Notification?.permission === 'granted';
  if (!foreground && !system) return;
  const message = due.map(item => item.text).join('\n');
  if (foreground) {
    $('reminder-content').textContent = message;
    $('reminder-dialog').showModal();
  }
  if (system) {
    registration.showNotification('家长助手 · 待办提醒',{
      body:'有待办需要查看。',icon:'./icon-192.png',tag:'parent-reminder'
    }).catch(() => {});
  }
  commit({...state,seen:[...state.seen,...due.map(item => item.key)].slice(-1000)});
}
$('reminder-tasks').onclick = () => {
  $('reminder-dialog').close();
  $('task-filter').value = 'active';
  selectTab('tasks');
  render();
};
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').then(() => navigator.serviceWorker.ready)
    .then(ready => { registration = ready; checkReminders(); }).catch(() => {});
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) { render(); checkReminders(); }
});
window.addEventListener('focus',checkReminders);
setInterval(checkReminders,30000);
if (location.hash === '#tasks') selectTab('tasks');
render();
checkReminders();
