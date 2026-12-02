// 휴대폰 캘린더에 넣기 (.ics): 여행 기간, 비행기, 시간이 정해진 예약, 할 일 마감.
// 캘린더 앱이 미리 알림을 띄워 준다 (서버·푸시 없이 0원).
// 아이폰은 파일을 직접 받기보다 주소로 열어야 '모두 추가'가 떠서, /api/ics 가 내용을 그대로 돌려준다.
import { store } from './store.js';
import { addDays } from '../ui/util.js';
import { listBookings } from './bookings.js';

const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/[,;]/g, (m) => `\\${m}`).replace(/\n/g, '\\n');
const d8 = (iso) => iso.replaceAll('-', '');
const t6 = (t) => `${t.replace(':', '').padStart(4, '0')}00`;
// 줄이 75바이트를 넘으면 접는다 (규격)
const fold = (line) => {
  const out = [];
  let cur = '';
  for (const ch of line) {
    if (new TextEncoder().encode(cur + ch).length > 73) { out.push(cur); cur = ' ' + ch; } else cur += ch;
  }
  out.push(cur);
  return out.join('\r\n');
};
const alarm = (trigger, text) => ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(text)}`, `TRIGGER:${trigger}`, 'END:VALARM'];

function event({ uid, title, date, time, endDate, note, alarms = [] }) {
  const L = ['BEGIN:VEVENT', `UID:${uid}@triplog`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`, `SUMMARY:${esc(title)}`];
  if (time) {
    // 시간대 없는 '현지 시각' (그때 폰이 있는 곳의 시각으로 알림)
    L.push(`DTSTART:${d8(date)}T${t6(time)}`, `DURATION:PT1H`);
  } else {
    L.push(`DTSTART;VALUE=DATE:${d8(date)}`, `DTEND;VALUE=DATE:${d8(addDays(endDate || date, 1))}`);
  }
  if (note) L.push(`DESCRIPTION:${esc(note)}`);
  alarms.forEach(([trig, text]) => L.push(...alarm(trig, text || title)));
  L.push('END:VEVENT');
  return L;
}

export async function buildIcs(trip) {
  const [flights, tasks, bookings] = await Promise.all([
    store.list('flight_prices', trip.id), store.list('tasks', trip.id), listBookings(trip.id).catch(() => []),
  ]);
  const ev = [];
  if (trip.start_date) {
    ev.push(...event({ uid: `trip-${trip.id}`, title: `✈ ${trip.title}`, date: trip.start_date, endDate: addDays(trip.start_date, trip.nights ?? 0), alarms: [['-P7D', `${trip.title} 일주일 전이에요`]] }));
  }
  const f = flights.find((x) => x.booked);
  if (f && trip.start_date && f.out_depart_time) {
    ev.push(...event({
      uid: `fl-out-${f.id}`, title: `✈ ${f.out_flight_no || '가는 편'} ${f.from_airport || ''}→${f.to_airport || ''} 출발`, date: f.depart_date || trip.start_date, time: f.out_depart_time,
      note: [f.confirmation && `예약번호 ${f.confirmation}`, '국제선은 2시간 전까지 공항 도착'].filter(Boolean).join('\n'),
      alarms: [['-P1D', '내일 출발이에요. 온라인 체크인·여권 확인'], ['-PT4H', '공항으로 출발할 시간이에요']],
    }));
  }
  if (f && trip.end_date && f.ret_depart_time) {
    ev.push(...event({
      uid: `fl-ret-${f.id}`, title: `✈ ${f.ret_flight_no || '오는 편'} ${f.to_airport || ''}→${f.from_airport || ''} 출발`, date: f.return_date || trip.end_date, time: f.ret_depart_time,
      note: '현지 시각', alarms: [['-PT4H', '공항으로 출발할 시간이에요']],
    }));
  }
  for (const b of bookings.filter((x) => x.on_date && x.status !== '취소' && x.kind !== '항공')) {
    ev.push(...event({
      uid: `bk-${b.id}`, title: `${b.kind === '숙소' ? '🏨' : '🎫'} ${b.title}`, date: b.on_date, time: b.at_time,
      note: [b.confirmation && `예약번호 ${b.confirmation}`, b.place_name].filter(Boolean).join('\n'),
      alarms: b.at_time ? [['-PT1H', `${b.title} 1시간 전`]] : [],
    }));
  }
  if (trip.start_date) {
    for (const t of tasks.filter((x) => !x.is_packing && !x.done && x.due_offset != null)) {
      const date = addDays(trip.start_date, t.due_offset);
      if (date < new Date().toISOString().slice(0, 10)) continue;
      ev.push(...event({ uid: `task-${t.id}`, title: `☐ ${t.content}`, date, note: `${trip.title} 준비`, alarms: [['PT9H', t.content]] }));
    }
  }
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Trip Log//KO', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${esc(trip.title)}`, ...ev, 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}

const b64url = (str) => {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

// 캘린더에 넣기: 주소로 열기 (아이폰·안드로이드 모두 캘린더 추가 화면이 뜬다)
export async function openCalendar(trip) {
  const ics = await buildIcs(trip);
  const count = (ics.match(/BEGIN:VEVENT/g) || []).length;
  location.href = `/api/ics?n=triplog&d=${b64url(ics)}`;
  return count;
}
