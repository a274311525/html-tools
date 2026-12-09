const categories = [
  ['考试', /考试|测验|听写|小测|统考|月考|期中考|期末考/],
  ['作业', /作业|练习|背诵|订正|复习|预习|抄写|朗读|打卡/],
  ['交材料', /提交|上交|上传|签字|回执|表格|登记|交费|缴费/],
  ['带物品', /请带|带上|携带|带好|带来|准备|自备|穿校服/],
  ['活动', /活动|报名|家长会|运动会|集合|演出|出游/],
  ['课程变动', /停课|调课|补课|放学|返校|请假|到校|校门/],
];

export function localDate(date = new Date()) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return [date.getFullYear(), month, day].join('-');
}

export function dateTime(day, time) {
  return new Date(day + 'T' + time + ':00');
}

function makeDate(year, month, day) {
  const date = new Date(year, month - 1, day, 12);
  return date.getFullYear() === year && date.getMonth() === month - 1 &&
    date.getDate() === day ? date : null;
}

function deadlineFrom(source, date) {
  const mentions = [...source.matchAll(/(?:(\d{4})[年/-])?(\d{1,2})[月/-](\d{1,2})(?:日|号)?|今天|今晚|明天|明早|明晚|后天/g)];
  const timeMatches = [...source.matchAll(/(凌晨|早上|上午|中午|下午|傍晚|晚上|晚)?\s*(\d{1,2})(?:[:：](\d{2})|[点时](?:(半)|(\d{1,2})分?)?)/g)];
  if (mentions.length !== 1) return {day:'', time:''};
  const match = mentions[0];
  let day;
  if (match[2]) {
    if (Number(match[1] || date.getFullYear()) < 1900) return {day:'', time:''};
    day = makeDate(Number(match[1] || date.getFullYear()), Number(match[2]), Number(match[3]));
  } else {
    const offset = /明/.test(match[0]) ? 1 : match[0] === '后天' ? 2 : 0;
    day = new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset, 12);
  }
  if (!day) return {day:'', time:''};
  const time = timeMatches[0];
  if (!time || timeMatches.length > 1) return {day:localDate(day), time:''};
  const period = time[1] || ({今晚:'晚上',明晚:'晚上',明早:'早上'}[match[0]] || '');
  let hour = Number(time[2]);
  const minute = Number(time[3] || (time[4] ? 30 : time[5]) || 0);
  if (!period && !time[3] && hour < 12) return {day:localDate(day), time:''};
  if (/下午|傍晚|晚上|晚/.test(period) && hour < 12) hour += 12;
  if (period === '中午' && hour === 1) hour += 12;
  if (/凌晨|上午|早上/.test(period) && hour === 12) hour = 0;
  const validTime = hour < 24 && minute < 60;
  return {day:localDate(day), time:validTime
    ? String(hour).padStart(2,'0') + ':' + String(minute).padStart(2,'0') : ''};
}

export function signature(source) {
  return source.normalize('NFKC').replace(/[\s\p{P}]/gu, '').toLowerCase();
}

export function organize(text, referenceDate) {
  const lines = text.split(/[\r\n。；;！？]+|[，,、]\s*(?=(?:另外[，,]?\s*)?(?:今天|今晚|明天|明早|明晚|后天|\d{1,2}月\d{1,2}日)[^，,\r\n。；;！？]{0,28}(?:考试|测验|听写|小测|统考|月考|期中考|期末考))/)
    .map(line => line.replace(/^\s*(?:[•·●]|\d{1,2}[、.)）])\s*/, '').trim())
    .filter(Boolean);
  const tasks = [];
  for (const source of lines) {
    const previous = tasks.at(-1);
    const dateFollows = /^(?:截止(?:时间|日期)?|最迟|务必在|请于)[:：]?/.test(source);
    if (previous && dateFollows && !previous.day && source.length < 70) {
      previous.source += '\n' + source;
      Object.assign(previous, deadlineFrom(previous.source, referenceDate));
      continue;
    }
    const category = categories.find(([, pattern]) => pattern.test(source))?.[0];
    const actionable = category || /请|务必|截止|提醒|完成|记得|确认|需要|必须/.test(source);
    if (!actionable) continue;
    tasks.push({title:source.slice(0,500), source, category:category || '待核对',
      urgent:/紧急|重要通知|务必|临时停课|取消活动/.test(source),
      ...deadlineFrom(source, referenceDate)});
  }
  if (!tasks.length && lines.length) {
    tasks.push({title:lines[0].slice(0,500), source:lines[0], category:'待核对',
      ...deadlineFrom(lines[0], referenceDate)});
  }
  return tasks;
}

export function dateOnlyReminder(task, now, review) {
  if (!task.day || task.time) return null;
  const today = localDate(now);
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 12);
  if (task.day === today) return {key:'date|' + task.id + '|' + task.day + '|today', label:'今天'};
  if (task.day === localDate(tomorrow) && now >= dateTime(today, review)) {
    return {key:'date|' + task.id + '|' + task.day + '|eve', label:'明天'};
  }
  return null;
}
