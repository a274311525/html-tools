import {dateOnlyReminder, dateTime, localDate, organize, signature} from './organize.js?v=2';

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
let workerReady;
let testingNotification = false;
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
  const dateType = task.category === '考试' ? '考试日期' :
    /活动|课程变动/.test(task.category) && !/截止|最迟|前提交|前报名/.test(task.source) ? '安排' : '截止';
  const deadline = task.day ? dateType + ' ' + task.day + (task.time ? ' ' + task.time : '') : dateType + '待核对';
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
  if (!task.done && task.day && !task.time) {
    info.append(node('p','原文没有明确几点。先按日期提醒，确认后可补充时间。','time-hint'));
  }
  top.append(toggle,info);
  const bottom = node('div',null,'task-foot');
  const source = node('details');
  const imported = state.imports.find(item => item.id === task.importId);
  source.append(node('summary','查看原文'),
    node('p',task.source,'source'));
  if (imported) source.append(node('p','通知日期 ' + imported.reference + ' · 导入日期 ' + imported.day));
  const edit = node('button',task.day && !task.time ? '补充时间' : '编辑','quiet');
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
  const brief = active.filter(task => task.imported === day || (task.day && task.day <= day) ||
    dateOnlyReminder(task,now,state.settings.review));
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
  const missingTimes = tasks.filter(task => task.day && !task.time).length;
  return {ok:true,message:'已保存 ' + tasks.length + ' 项待办。' +
    (missingTimes ? missingTimes + ' 项只有日期，可先按日期提醒。' : '')};
}

function recoverImportedExams() {
  if (state.examImportVersion === 2 || !saved?.imports?.length) return;
  const tasks = [...state.tasks];
  const today = localDate();
  const activeDates = new Set();
  for (const item of state.imports) {
    let count = 0;
    for (const exam of organize(item.text,dateTime(item.reference,'12:00'))) {
      if (exam.category !== '考试' || !exam.day || exam.day < today) continue;
      const key = signature(exam.source);
      const index = tasks.findIndex(task => task.importId === item.id && signature(task.source) === key);
      if (index >= 0) {
        tasks[index] = {...tasks[index],category:'考试'};
      } else if (!tasks.some(task => task.day === exam.day && signature(task.source) === key)) {
        tasks.push({...exam,id:crypto.randomUUID(),importId:item.id,imported:item.day,done:false});
        count++;
      }
    }
    if (count) activeDates.add(item.id);
  }
  const imports = state.imports.map(item => activeDates.has(item.id) ?
    {...item,count:tasks.filter(task => task.importId === item.id).length} : item);
  commit({...state,examImportVersion:2,tasks,imports});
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
    $('edit-status').textContent = '请填写事项。填了具体时间时，也要填写日期。';
    return;
  }
  if (commit({...state,tasks:state.tasks.map(task =>
    task.id === editing ? {...task,title,day,time} : task)})) {
    $('edit-dialog').close();
    checkReminders();
  }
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
function notificationStatus(message, help = false) {
  $('system-status').textContent = message;
  if (help) $('system-help').open = true;
}

function notificationSupported() {
  return window.isSecureContext && 'serviceWorker' in navigator &&
    typeof window.Notification?.requestPermission === 'function';
}

if (!notificationSupported()) notificationStatus('当前浏览器不支持网页系统通知。请查看下方的授权步骤。');
else if (Notification.permission === 'denied') notificationStatus('本站通知已被拦截，可在浏览器的网站权限里重新允许。');
else if (state.settings.system && Notification.permission === 'granted') notificationStatus('已授权，可再次测试。');
else notificationStatus('点击按钮检查通知权限并发送测试。');

function waitForNotification(promise, ms, fallback) {
  let timer;
  return Promise.race([promise,new Promise(resolve => { timer = setTimeout(resolve,ms,fallback); })])
    .finally(() => clearTimeout(timer));
}

$('test-page-reminder').onclick = () => {
  $('reminder-content').textContent = '网页内提醒测试。如果看到了这个弹窗，网页提醒可以使用。';
  $('reminder-dialog').showModal();
};

$('test-notification').onclick = async () => {
  if (testingNotification) return;
  if (!notificationSupported()) {
    notificationStatus('当前浏览器不支持网页系统通知。可用下方步骤换浏览器，也可先测试网页内提醒。',true);
    return;
  }
  if (Notification.permission === 'denied') {
    notificationStatus('本站通知权限已关闭。请在浏览器的网站权限里开启后重试。',true);
    return;
  }
  testingNotification = true;
  $('test-notification').disabled = true;
  notificationStatus('正在检查浏览器通知权限…');
  try {
    // Keep the permission request in the tap handler, before waiting on the service worker.
    const permission = Notification.permission === 'granted' ? 'granted' :
      await waitForNotification(Notification.requestPermission(),12000,'timeout');
    if (permission !== 'granted') {
      notificationStatus(permission === 'denied' ? '本站通知权限已关闭，请按下方步骤开启。' :
        '浏览器没有授予通知权限。请检查地址栏的提示或下方的网站权限设置。',true);
      return;
    }
    notificationStatus('浏览器已授权，正在准备测试通知…');
    const ready = registration || await waitForNotification(workerReady,6000,null);
    if (!ready) {
      notificationStatus('已授权，但浏览器的通知服务未启动。请刷新网页后重试。',true);
      return;
    }
    const sent = await waitForNotification(ready.showNotification('家长助手 · 通知测试',{
      body:'这是一条家长助手测试通知。',icon:new URL('./icon-192.png',location.href).href,tag:'parent-test'
    }).then(() => true),6000,false);
    if (!sent) {
      notificationStatus('浏览器未确认发送测试通知。请查看下方的权限设置。',true);
      return;
    }
    if (settings({system:true})) notificationStatus('浏览器已发送测试通知。若通知栏没有出现，请检查手机是否允许此浏览器发通知。',true);
  } catch {
    notificationStatus('系统通知测试失败。请检查下方网站权限和手机浏览器通知开关。',true);
  } finally {
    testingNotification = false;
    $('test-notification').disabled = false;
  }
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
    const byDate = dateOnlyReminder(task,now,state.settings.review);
    if (byDate && !state.seen.includes(byDate.key)) {
      due.push({key:byDate.key,text:byDate.label + ' · ' + task.title + '（请核对具体时间）'});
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
  workerReady = navigator.serviceWorker.register('./sw.js').then(() => navigator.serviceWorker.ready)
    .then(ready => { registration = ready; checkReminders(); return ready; }).catch(() => null);
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) { render(); checkReminders(); }
});
window.addEventListener('focus',checkReminders);
setInterval(checkReminders,30000);
if (location.hash === '#tasks') selectTab('tasks');
recoverImportedExams();
render();
checkReminders();
