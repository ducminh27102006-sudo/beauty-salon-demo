import { createServer } from 'node:http';
import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const base = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.SALON_PORT || 8787);
const origin = 'http://localhost:' + port;
const dataDir = process.env.SALON_DATA_DIR || join(base, 'data');
const database = join(dataDir, 'salon.json');
const callback = origin + '/auth/google/callback';
const googleConfig = join(base, 'google-oauth.json');
const google = existsSync(googleConfig) ? JSON.parse(readFileSync(googleConfig, 'utf8').replace(/^\uFEFF/, '')).web : null;
const googleReady = Boolean(google?.client_id && google?.client_secret);
const sessions = new Map();
const flows = new Map();
const loginAttempts = new Map();
const hour = 3_600_000;
const token = () => randomBytes(32).toString('base64url');
const normalize = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
const clean = value => typeof value === 'string' ? value.trim() : '';
const categories = ['Tóc', 'Móng', 'Massage'];
const transitions = {pending:['confirmed','cancelled'],confirmed:['in_progress','cancelled'],in_progress:['completed'],completed:[],cancelled:[]};
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/hero.webp', ['hero.webp', 'image/webp']]
]);

function dayOffset(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(value => String(value).padStart(2, '0')).join('-');
}

function passwordHash(password, salt = randomBytes(16).toString('hex')) {
  return salt + ':' + scryptSync(password, salt, 64).toString('hex');
}

function matchesPassword(password, stored) {
  const [salt, digest] = stored.split(':');
  return timingSafeEqual(Buffer.from(digest, 'hex'), Buffer.from(passwordHash(password, salt).split(':')[1], 'hex'));
}

function seed() {
  return {
    accounts: [
      {id:'demo', username:'an.customer', email:'an.customer@example.test', name:'Đỗ Minh An', role:'customer'},
      {id:'staff-lan', username:'lan.staff', email:'lan.staff@example.test', name:'Trần Thị Lan', role:'staff', staffId:'ST01'},
      {id:'manager', username:'manager', email:'manager@example.test', name:'Nguyễn Văn A', role:'manager'}
    ].map(account => ({...account, password:passwordHash('Salon@123')})),
    services: [
      {id:'S01',name:'Cắt tóc',category:'Tóc',price:100000,duration:30},
      {id:'S02',name:'Nhuộm tóc',category:'Tóc',price:550000,duration:90},
      {id:'S03',name:'Uốn tóc',category:'Tóc',price:450000,duration:90},
      {id:'S04',name:'Sơn gel',category:'Móng',price:150000,duration:45},
      {id:'S05',name:'Đắp móng',category:'Móng',price:250000,duration:60},
      {id:'S06',name:'Massage mặt',category:'Massage',price:200000,duration:45}
    ],
    staff: [
      {id:'ST01',name:'Trần Thị Lan',position:'Chuyên viên tóc'},
      {id:'ST02',name:'Lê Minh',position:'Chuyên viên móng'},
      {id:'ST03',name:'Nguyễn Hoa',position:'Chuyên viên massage'}
    ],
    appointments: [
      {id:'AP001',date:dayOffset(1),start:540,end:615,staff:'ST01',customer:'Đỗ Minh An',owner:'demo',services:['S01','S04'],description:'Cắt tóc, Sơn gel',total:250000,status:'pending'},
      {id:'AP002',date:dayOffset(-1),start:600,end:690,staff:'ST01',customer:'Đỗ Minh An',owner:'demo',services:['S02'],description:'Nhuộm tóc',total:550000,status:'completed'}
    ]
  };
}

let db = existsSync(database) ? JSON.parse(readFileSync(database, 'utf8')) : seed();
const dummyPassword = passwordHash(token());

function changeDb(edit) {
  const next = structuredClone(db);
  const result = edit(next);
  mkdirSync(dataDir, {recursive:true});
  const temp = database + '.tmp';
  writeFileSync(temp, JSON.stringify(next, null, 2), {encoding:'utf8', mode:0o600});
  renameSync(temp, database);
  db = next;
  return result;
}

function fail(status, message) {
  throw Object.assign(new Error(message), {status});
}

function send(res, status, value) {
  res.writeHead(status, {'Content-Type':'application/json; charset=utf-8'});
  res.end(JSON.stringify(value));
}

function redirect(res, location) {
  res.writeHead(303, {Location:location});
  res.end();
}

function cookie(req, key) {
  return req.headers.cookie?.split(';').map(part => part.trim()).find(part => part.startsWith(key + '='))?.slice(key.length + 1);
}

function setCookie(res, key, value, age) {
  res.appendHeader('Set-Cookie', key + '=' + value + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + age);
}

function findAccount(req) {
  const key = cookie(req, 'salon_session');
  const entry = sessions.get(key);
  if (!entry || entry.expires <= Date.now()) {
    sessions.delete(key);
    return null;
  }
  return db.accounts.find(account => account.id === entry.id) || null;
}

function signIn(req, res, account) {
  sessions.delete(cookie(req, 'salon_session'));
  const key = token();
  for (const [oldKey, value] of sessions) {
    if (value.expires <= Date.now()) sessions.delete(oldKey);
  }
  sessions.set(key, {id:account.id, expires:Date.now() + 12 * hour});
  setCookie(res, 'salon_session', key, 12 * 3600);
}

function view(account) {
  const user = account ? {
    name:account.name, email:account.email, username:account.username, role:account.role, googleLinked:Boolean(account.googleSub)
  } : null;
  const appointments = db.appointments.filter(item => account && (
    account.role === 'manager' || (account.role === 'staff' && item.staff === account.staffId) || (account.role === 'customer' && item.owner === account.id)
  )).map(({owner, ...item}) => item);
  return {user, googleReady, db:{appointments, services:db.services, staff:db.staff}};
}

async function body(req) {
  if (req.headers['content-type'] !== 'application/json') fail(415, 'Yêu cầu cần gửi dữ liệu JSON.');
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 16_384) fail(413, 'Dữ liệu gửi quá dài.');
  }
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value;
  } catch {
    fail(400, 'Dữ liệu không hợp lệ.');
  }
}

function requireRole(account, role) {
  if (!account) fail(401, 'Hãy đăng nhập để tiếp tục.');
  if (account.role !== role) fail(403, 'Tài khoản không có quyền thực hiện thao tác này.');
}

function register(input) {
  const username = normalize(input.username);
  const email = normalize(input.email);
  const name = clean(input.name);
  if (!name || name.length > 50) fail(400, 'Hãy nhập họ tên, tối đa 50 ký tự.');
  if (!/^[a-z0-9._-]{3,24}$/.test(username)) fail(400, 'Tên đăng nhập cần 3–24 ký tự gồm chữ, số, dấu chấm, gạch ngang hoặc gạch dưới.');
  if (email.length > 254 || !emailPattern.test(email)) fail(400, 'Hãy nhập địa chỉ email hợp lệ.');
  if (typeof input.password !== 'string' || input.password.length < 8 || input.password.length > 128) fail(400, 'Mật khẩu cần 8–128 ký tự.');
  if (db.accounts.some(a => a.username === username || a.email === email)) fail(409, 'Tên đăng nhập hoặc email đã được dùng.');
  const account = {id:randomUUID(), username, email, name, role:'customer', password:passwordHash(input.password)};
  changeDb(next => next.accounts.push(account));
  return account;
}

function login(req, input) {
  const identity = normalize(input.identity);
  const now = Date.now();
  const address = req.socket.remoteAddress;
  const record = loginAttempts.get(address);
  const attempt = record && record.expires > now ? record : {count:0, expires:now + 60_000};
  if (attempt.count >= 15) fail(429, 'Bạn đã thử quá nhiều lần. Hãy thử lại sau một phút.');
  const account = db.accounts.find(a => a.username === identity || a.email === identity);
  const password = typeof input.password === 'string' && input.password.length <= 128 ? input.password : '';
  const valid = matchesPassword(password, account?.password || dummyPassword);
  if (!account?.password || !valid) {
    attempt.count++;
    loginAttempts.set(address, attempt);
    fail(401, 'Tên đăng nhập, email hoặc mật khẩu không đúng.');
  }
  return account;
}

function salonAction(account, input) {
  switch (input.action) {
    case 'book': {
      requireRole(account, 'customer');
      const serviceIds = Array.isArray(input.services) ? input.services : [];
      const selected = db.services.filter(item => serviceIds.includes(item.id));
      if (!selected.length || selected.length !== serviceIds.length) fail(400, 'Hãy chọn dịch vụ có trong danh mục.');
      const date = clean(input.date);
      const time = clean(input.time);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^(09|1[0-8]):(00|30)$/.test(time)) fail(400, 'Ngày hoặc giờ hẹn không hợp lệ.');
      const scheduled = new Date(date + 'T' + time);
      if (!Number.isFinite(scheduled.getTime()) || scheduled.getDate() !== Number(date.slice(-2))) fail(400, 'Ngày hẹn không hợp lệ.');
      if (scheduled.getTime() - Date.now() < 6 * hour) fail(400, 'Bạn cần đặt lịch trước ít nhất 6 giờ.');
      const start = scheduled.getHours() * 60 + scheduled.getMinutes();
      const end = start + selected.reduce((sum,item) => sum + item.duration, 0);
      if (end > 19 * 60) fail(400, 'Dịch vụ kết thúc sau 19:00. Hãy chọn giờ sớm hơn.');
      const active = db.appointments.filter(item => item.date === date && item.status !== 'cancelled');
      const assignedCount = person => active.filter(item => item.staff === person.id).length;
      const available = db.staff.filter(person => (!input.staff || input.staff === person.id) &&
        !active.some(item => item.staff === person.id && start < item.end && end > item.start));
      available.sort((a,b) => assignedCount(a) - assignedCount(b));
      if (!available.length) fail(409, 'Khung giờ này đã kín. Hãy chọn giờ hoặc nhân viên khác.');
      const worker = available[0];
      changeDb(next => next.appointments.push({
        id:'AP-' + randomUUID().slice(0,8).toUpperCase(), date, start, end, staff:worker.id, customer:account.name, owner:account.id,
        services:selected.map(item => item.id), description:selected.map(item => item.name).join(', '),
        total:selected.reduce((sum,item) => sum + item.price, 0), status:'pending'
      }));
      return 'Đã đặt lịch với ' + worker.name + '.';
    }
    case 'change':
    case 'cancel': {
      const staff = input.action === 'change';
      requireRole(account, staff ? 'staff' : 'customer');
      const status = staff ? input.status : 'cancelled';
      changeDb(next => {
        const booking = next.appointments.find(item => item.id === input.id && (staff ? item.staff === account.staffId : item.owner === account.id));
        if (!booking) fail(404, 'Không tìm thấy lịch hẹn.');
        if (!transitions[booking.status].includes(status)) fail(409, 'Trạng thái của lịch hẹn đã thay đổi.');
        if (!staff && new Date(booking.date + 'T00:00:00').getTime() + booking.start * 60_000 - Date.now() < 2 * hour) {
          fail(400, 'Chỉ có thể hủy lịch còn ít nhất 2 giờ.');
        }
        booking.status = status;
      });
      return staff ? 'Đã cập nhật trạng thái.' : 'Đã hủy lịch hẹn.';
    }
    case 'edit':
    case 'remove': {
      requireRole(account, 'manager');
      const catalog = input.type === 'catalog';
      if (!catalog && input.type !== 'staff') fail(400, 'Danh mục không hợp lệ.');
      changeDb(next => {
        const items = catalog ? next.services : next.staff;
        const row = items.find(item => item.id === input.id);
        if (input.id && !row) fail(404, 'Không tìm thấy mục này.');
        if (input.action === 'remove') {
          if (!row) fail(404, 'Không tìm thấy mục này.');
          if (next.appointments.some(item => catalog ? item.services.includes(row.id) : item.staff === row.id) ||
              (!catalog && next.accounts.some(user => user.staffId === row.id))) {
            fail(409, 'Mục này đang được dùng trong lịch hẹn hoặc tài khoản.');
          }
          items.splice(items.indexOf(row), 1);
          return;
        }
        const name = clean(input.name);
        const position = clean(input.position);
        const {category, price, duration} = input;
        if (!name || name.length > (catalog ? 15 : 80)) fail(400, 'Tên không hợp lệ.');
        if (catalog && (!categories.includes(category) || !Number.isInteger(price) || price < 1 || price > 100000000 ||
            !Number.isInteger(duration) || duration < 1 || duration > 600)) fail(400, 'Thông tin dịch vụ không hợp lệ.');
        if (!catalog && (!position || position.length > 80)) fail(400, 'Vị trí không hợp lệ.');
        const values = catalog ? {name, category, price, duration} : {name, position};
        if (row) Object.assign(row, values);
        else items.push({id:randomUUID(), ...values});
      });
      return input.action === 'remove' ? 'Đã xóa.' : 'Đã lưu thay đổi.';
    }
    default:
      fail(400, 'Thao tác không hợp lệ.');
  }
}

function startGoogle(req, res, url) {
  if (!googleReady) return redirect(res, '/?google=unavailable');
  const account = findAccount(req);
  const link = url.searchParams.get('link') === '1';
  if (link && (account?.role !== 'customer' || !account.password)) return redirect(res, '/?google=failed');
  const state = token();
  for (const [key, flow] of flows) {
    if (flow.expires <= Date.now()) flows.delete(key);
  }
  flows.delete(cookie(req, 'salon_google'));
  flows.set(state, {accountId:link ? account.id : null, expires:Date.now() + 600_000});
  setCookie(res, 'salon_google', state, 600);
  const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  auth.search = new URLSearchParams({
    client_id:google.client_id, redirect_uri:callback, response_type:'code', scope:'openid email profile',
    state, prompt:'select_account'
  });
  redirect(res, auth.href);
}

async function finishGoogle(req, res, url) {
  const state = cookie(req, 'salon_google');
  const code = url.searchParams.get('code');
  const flow = flows.get(state);
  flows.delete(state);
  setCookie(res, 'salon_google', '', 0);
  if (!googleReady || !state || state !== url.searchParams.get('state') || !flow || flow.expires <= Date.now() || !code) {
    return redirect(res, '/?google=failed');
  }
  try {
    const tokens = await fetch('https://oauth2.googleapis.com/token', {
      method:'POST', signal:AbortSignal.timeout(10_000),
      body:new URLSearchParams({code, client_id:google.client_id, client_secret:google.client_secret, redirect_uri:callback, grant_type:'authorization_code'})
    });
    if (!tokens.ok) return redirect(res, '/?google=failed');
    const {access_token:accessToken} = await tokens.json();
    if (!accessToken) return redirect(res, '/?google=failed');
    const userInfo = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers:{Authorization:'Bearer ' + accessToken}, signal:AbortSignal.timeout(10_000)
    });
    if (!userInfo.ok) return redirect(res, '/?google=failed');
    const profile = await userInfo.json();
    const email = normalize(profile.email);
    if (!profile.sub || profile.email_verified !== true || !emailPattern.test(email)) return redirect(res, '/?google=failed');
    let account = db.accounts.find(user => user.googleSub === profile.sub);
    if (flow.accountId) {
      const signedIn = findAccount(req);
      if (signedIn?.id !== flow.accountId || signedIn.email !== email || (account && account.id !== signedIn.id) ||
          (signedIn.googleSub && signedIn.googleSub !== profile.sub)) return redirect(res, '/?google=mismatch');
      account = changeDb(next => {
        const user = next.accounts.find(item => item.id === signedIn.id);
        user.googleSub = profile.sub;
        return user;
      });
    } else if (!account) {
      if (db.accounts.some(user => user.email === email)) return redirect(res, '/?google=already');
      account = {id:randomUUID(), email, name:clean(profile.name).slice(0,50) || email, role:'customer', googleSub:profile.sub};
      changeDb(next => next.accounts.push(account));
    }
    signIn(req, res, account);
    redirect(res, '/?google=success');
  } catch (error) {
    console.error('Google login:', error.name);
    redirect(res, '/?google=failed');
  }
}

const server = createServer(async (req,res) => {
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'");
  try {
    if (req.headers.host !== 'localhost:' + port) fail(400, 'Hãy mở ' + origin + '.');
    const url = new URL(req.url, origin);
    const path = url.pathname;
    const account = findAccount(req);
    if (req.method === 'GET') {
      if (path === '/api/state') return send(res, 200, view(account));
      if (path === '/auth/google') return startGoogle(req, res, url);
      if (path === '/auth/google/callback') return await finishGoogle(req, res, url);
      if (assets.has(path)) {
        const [file, type] = assets.get(path);
        res.writeHead(200, {'Content-Type':type});
        return res.end(readFileSync(join(base,'dist',file)));
      }
    }
    if (req.method === 'POST') {
      if (req.headers.origin !== origin) fail(403, 'Yêu cầu phải gửi từ trang salon.');
      const input = await body(req);
      if (path === '/api/login' || path === '/api/register') {
        const user = path === '/api/login' ? login(req, input) : register(input);
        signIn(req, res, user);
        return send(res, 200, view(user));
      }
      if (path === '/api/logout') {
        sessions.delete(cookie(req, 'salon_session'));
        setCookie(res, 'salon_session', '', 0);
        return send(res, 200, view(null));
      }
      if (path === '/api/salon') {
        const message = salonAction(findAccount(req), input);
        return send(res, 200, {...view(findAccount(req)), message});
      }
    }
    fail(404, 'Không tìm thấy trang.');
  } catch (error) {
    if (!error.status) console.error(error);
    if (!res.headersSent) send(res, error.status || 500, {error:error.status ? error.message : 'Máy chủ gặp lỗi. Hãy thử lại.'});
    else res.end();
  }
});

server.on('error', error => {
  console.error(error.code === 'EADDRINUSE' ? 'Cổng ' + port + ' đang được sử dụng. Mở ' + origin + ' nếu salon đã chạy.' : error.message);
  process.exitCode = 1;
});
server.listen(port, '127.0.0.1', () => {
  console.log('Mộc Beauty Studio • ' + origin);
  if (process.argv.includes('--open') && process.platform === 'win32') {
    const browser = spawn('rundll32.exe', ['url.dll,FileProtocolHandler', origin], {stdio:'ignore', windowsHide:true});
    browser.on('error', () => console.log('Mở trình duyệt và vào ' + origin));
    browser.unref();
  }
});
