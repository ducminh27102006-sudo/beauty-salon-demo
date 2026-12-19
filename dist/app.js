const app = document.querySelector('#app');
const nav = document.querySelector('#navigation');
const accountMenu = document.querySelector('#account-menu');
const modal = document.querySelector('#modal');
const toast = document.querySelector('#toast');
const hour = 3600000;
const categories = ['Tóc', 'Móng', 'Massage'];
const symbols = ['✂', '✦', '✳'];
const states = { pending:'Chờ xác nhận', confirmed:'Đã xác nhận', in_progress:'Đang thực hiện', completed:'Hoàn thành', cancelled:'Đã hủy' };
const transitions = { pending:['confirmed','cancelled'], confirmed:['in_progress','cancelled'], in_progress:['completed'], completed:[], cancelled:[] };
const pages = {
  guest: { home:'Trang chủ', services:'Dịch vụ' },
  customer: { home:'Trang chủ', services:'Dịch vụ', history:'Lịch hẹn của tôi' },
  staff: { assigned:'Lịch được giao' },
  manager: { all:'Tất cả lịch hẹn', catalog:'Dịch vụ', staff:'Nhân viên', revenue:'Doanh thu' }
};
const roleNames = {customer:'Khách hàng', staff:'Nhân viên', manager:'Quản lý'};
const price = amount => new Intl.NumberFormat('vi-VN', {style:'currency',currency:'VND'}).format(amount);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[char]));
const pad = number => String(number).padStart(2,'0');
const day = (date = new Date()) => date.getFullYear()+'-'+pad(date.getMonth()+1)+'-'+pad(date.getDate());
const relative = days => { const date = new Date(); date.setDate(date.getDate()+days); return day(date); };
const showDay = value => value.split('-').reverse().join('/');
const showTime = value => pad(Math.floor(value/60))+':'+pad(value%60);
const starts = booking => new Date(booking.date+'T'+showTime(booking.start)).getTime();
const option = (value, label) => '<option value="'+esc(value)+'">'+esc(label)+'</option>';
const message = content => '<div class="panel empty">'+esc(content)+'</div>';
const button = (label, action, data = '', className = '') => '<button type="button" class="btn '+className+'" data-action="'+action+'" data-id="'+esc(data)+'">'+esc(label)+'</button>';

let db = {services:[], staff:[], appointments:[]};
let role = 'guest';
let account = null;
let googleReady = false;
let pendingBooking = null;
let category = '';
let toastTimer;

async function request(path, data) {
  const response = await fetch(path, data === undefined ? {} : {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data)
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Không thể kết nối máy chủ.');
  return result;
}

function setState(state) {
  account = state.user;
  role = account?.role || 'guest';
  googleReady = state.googleReady;
  db = state.db;
}

async function applyAction(action, values) {
  const result = await request('/api/salon', {action, ...values});
  setState(result);
  return result.message;
}

function announce(value) {
  toast.textContent = value;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.textContent = ''; }, 3600);
}
function currentPage() {
  const candidate = location.hash.slice(1);
  return Object.hasOwn(pages[role],candidate) ? candidate : Object.keys(pages[role])[0];
}
function goToRoleHome() {
  location.hash = Object.keys(pages[role])[0];
  window.scrollTo(0,0);
}
function serviceCards() {
  const items = db.services.filter(item => !category || item.category === category);
  return items.length ? items.map(item => {
    const symbol = symbols[categories.indexOf(item.category)];
    return '<article class="card"><div class="card-top"><span class="symbol" aria-hidden="true">'+symbol+'</span>'+esc(item.category)+'</div>'+
      '<h3>'+esc(item.name)+'</h3><p class="muted">'+item.duration+' phút</p>'+
      '<div class="card-top"><span class="price">'+price(item.price)+'</span>'+button('Chọn','book',item.id,'outline')+'</div></article>';
  }).join('') : message('Chưa có dịch vụ trong nhóm này.');
}
function catalogSection() {
  return '<section class="section" id="service-list"><div class="section-head"><div><p class="eyebrow">Bảng giá &amp; thời lượng</p><h2>Dịch vụ của Mộc</h2></div>'+
    '<div class="pills" aria-label="Lọc dịch vụ">'+['',...categories].map(item=>'<button class="pill" type="button" data-action="category" data-id="'+esc(item)+'" aria-pressed="'+(item===category)+'">'+(item||'Tất cả')+'</button>').join('')+'</div></div>'+
    '<div class="grid" id="service-cards">'+serviceCards()+'</div></section>';
}
function home() {
  return '<section class="hero"><div class="hero-copy"><p class="eyebrow">Tóc · Móng · Chăm sóc da</p><h1>Một chút <em>thảnh thơi.</em></h1>'+
    '<p>Chọn dịch vụ yêu thích, xem giá và đặt lịch làm đẹp theo thời gian của bạn.</p><div class="actions">'+button('Đặt lịch ngay','book','','light')+
    '<a class="btn outline" href="#services">Xem dịch vụ</a></div></div><img src="hero.webp" alt="Chân dung người mẫu với mái tóc đen dài" width="1350" height="900" fetchpriority="high"></section>'+catalogSection();
}
function workspace(title, sub, contents, actions = '') {
  return '<section class="workspace"><div class="workspace-head"><div><h1>'+title+'</h1><p class="muted">'+sub+'</p></div>'+actions+'</div>'+contents+'</section>';
}
function dropdown(id, choices, title) { return '<label>'+title+'<select id="'+id+'">'+choices+'</select></label>'; }
function bookingCards(appointments, mode) {
  if (!appointments.length) return message('Không có lịch hẹn phù hợp.');
  return appointments.slice().sort((a,b)=>starts(b)-starts(a)).map(booking => {
    const staff = db.staff.find(person=>person.id===booking.staff)?.name || 'Nhân viên';
    const changes = mode==='assigned' ? transitions[booking.status].map(state =>
      button(states[state],'change',booking.id+'|'+state,state==='cancelled'?'outline':'')).join('') : '';
    const cancel = mode==='history' && ['pending','confirmed'].includes(booking.status) && starts(booking)-Date.now()>=2*hour
      ? button('Hủy lịch','cancel',booking.id,'outline') : '';
    return '<article class="panel booking"><div><h3>'+esc(booking.description)+'</h3>'+
      '<p>'+showDay(booking.date)+' · '+showTime(booking.start)+'–'+showTime(booking.end)+' · '+esc(staff)+'</p>'+
      '<p class="muted">'+(mode==='history'?'':esc(booking.customer)+' · ')+esc(booking.id)+' · '+price(booking.total)+'</p></div>'+
      '<div class="actions"><span class="badge '+booking.status+'">'+states[booking.status]+'</span>'+changes+cancel+'</div></article>';
  }).join('');
}
function bookingHistory() {
  return workspace('Lịch hẹn của tôi','Theo dõi lịch đã đặt. Bạn có thể hủy lịch đang chờ hoặc đã xác nhận trước ít nhất 2 giờ.',
    '<div class="list">'+bookingCards(db.appointments,'history')+'</div>',button('Đặt lịch mới','book'));
}
function assigned() {
  return workspace('Lịch được giao','Cập nhật trạng thái những lịch hẹn được giao cho bạn.',
    '<div class="list" id="booking-results"></div>');
}
function all() {
  const statusOptions = Object.entries(states).map(([key,label])=>option(key,label)).join('');
  const staffOptions = db.staff.map(person=>option(person.id,person.name)).join('');
  return workspace('Tất cả lịch hẹn','Lọc lịch hẹn theo ngày, trạng thái, nhân viên hoặc tên khách hàng.',
    '<div class="filters"><label>Ngày hẹn<input id="filter-date" type="date"></label>'+
    dropdown('filter-status',option('','Tất cả')+statusOptions,'Trạng thái')+
    dropdown('filter-staff',option('','Tất cả')+staffOptions,'Nhân viên')+
    '<label>Khách hàng<input id="filter-customer" type="search" placeholder="Tìm theo tên"></label></div><div class="list" id="booking-results"></div>');
}
function listEditor(type) {
  const isService = type==='catalog';
  const items = isService ? db.services : db.staff;
  const noun = isService?'dịch vụ':'nhân viên';
  const entries = items.map(item=>'<article class="panel booking" data-name="'+esc(item.name.toLowerCase())+'"><div><h3>'+esc(item.name)+'</h3>'+
    '<p class="muted">'+(isService?esc(item.category)+' · '+item.duration+' phút · '+price(item.price):esc(item.position)+' · '+esc(item.id))+'</p></div>'+
    '<div class="actions">'+button('Sửa','edit',type+'|'+item.id,'outline')+button('Xóa','remove',type+'|'+item.id,'outline')+'</div></article>').join('');
  return workspace('Quản lý '+noun,'Thêm, sửa hoặc xóa '+noun+' trong danh mục của salon.',
    '<div class="filters"><label>Tìm '+noun+'<input id="search-list" type="search" placeholder="Tìm theo tên"></label></div><div class="list" id="editor-list">'+
    entries+'<div class="panel empty" id="editor-empty" '+(items.length?'hidden':'')+'>Không tìm thấy '+noun+'.</div></div>',button('Thêm '+noun,'edit',type+'|'));
}
function revenue() {
  return workspace('Báo cáo doanh thu','Doanh thu được tính từ các lịch hẹn đã hoàn thành trong khoảng ngày chọn.',
    '<form id="revenue-form" class="filters"><label>Từ ngày<input id="from" type="date" value="'+relative(-7)+'" required></label>'+
    '<label>Đến ngày<input id="to" type="date" value="'+relative(1)+'" required></label><button class="btn">Xem doanh thu</button></form><div id="revenue-results"></div>');
}
function renderRevenue() {
  const out = document.querySelector('#revenue-results');
  const from = document.querySelector('#from').value;
  const to = document.querySelector('#to').value;
  if (!from || !to || from>to) { out.innerHTML = message('Khoảng ngày không hợp lệ.'); return; }
  const matches = db.appointments.filter(item=>item.status==='completed' && item.date>=from && item.date<=to);
  const total = matches.reduce((sum,item)=>sum+item.total,0);
  out.innerHTML = '<div class="grid"><div class="metric"><span class="muted">Tổng doanh thu</span><strong>'+price(total)+'</strong></div>'+
    '<div class="metric"><span class="muted">Lịch hoàn thành</span><strong>'+matches.length+'</strong></div></div>'+
    '<div class="list" style="margin-top:16px">'+bookingCards(matches,'revenue')+'</div>';
}
function renderBookings() {
  const target = document.querySelector('#booking-results');
  const view = currentPage();
  let items = db.appointments;
  if (view==='all') {
    const date = document.querySelector('#filter-date').value;
    const status = document.querySelector('#filter-status').value;
    const staff = document.querySelector('#filter-staff').value;
    const customer = document.querySelector('#filter-customer').value.trim().toLowerCase();
    items = items.filter(item=>(!date||item.date===date)&&(!status||item.status===status)&&(!staff||item.staff===staff)&&item.customer.toLowerCase().includes(customer));
  }
  target.innerHTML = bookingCards(items,view);
}
const renderers = {home,services:catalogSection,history:bookingHistory,assigned,all,catalog:()=>listEditor('catalog'),staff:()=>listEditor('staff'),revenue};
function render() {
  const page = currentPage();
  nav.innerHTML = Object.entries(pages[role]).map(([key,label])=>'<a href="#'+key+'" '+(key===page?'aria-current="page"':'')+'>'+label+'</a>').join('');
  accountMenu.innerHTML = account
    ? '<button type="button" class="account-profile" data-action="profile"><strong>'+esc(account.name)+'</strong><span>'+roleNames[role]+'</span></button>'+
      '<button type="button" class="text-button" data-action="logout">Đăng xuất</button>'
    : '<button type="button" class="text-button" data-action="register">Đăng ký</button>'+button('Đăng nhập','login');
  app.innerHTML = renderers[page]();
  if (page==='assigned'||page==='all') renderBookings();
  if (page==='all') document.querySelector('.filters').addEventListener('input',renderBookings);
  if (page==='revenue') {
    document.querySelector('#revenue-form').addEventListener('submit',event=>{event.preventDefault();renderRevenue();});
    renderRevenue();
  }
  const search = document.querySelector('#search-list');
  if (search) search.addEventListener('input',()=>{
    const term = search.value.trim().toLowerCase();
    const rows = [...document.querySelectorAll('#editor-list article')];
    rows.forEach(row=>{row.hidden=!row.dataset.name.includes(term);});
    document.querySelector('#editor-empty').hidden=rows.some(row=>!row.hidden);
  });
}
function showModal(title, fields, submitLabel, submit, extra = '') {
  modal.innerHTML = '<div class="modal-head"><h2 id="modal-title">'+esc(title)+'</h2><button class="close" type="button" data-action="close" aria-label="Đóng">×</button></div>'+
    (submit ? '<form class="form-stack">'+fields+'<p class="form-error" role="alert"></p><button class="btn">'+esc(submitLabel)+'</button></form>' : fields)+extra;
  const form = modal.querySelector('form');
  form?.addEventListener('submit',async event=>{
    event.preventDefault();
    const button = form.querySelector('button[type=submit], button:not([type])');
    const alert = form.querySelector('.form-error');
    button.disabled = true;
    alert.textContent = '';
    try {
      await submit(new FormData(form));
    } catch (error) {
      alert.textContent = error.message || 'Không thể hoàn tất yêu cầu.';
    } finally {
      button.disabled = false;
    }
  });
  if (!modal.open) modal.showModal();
}
function finish(value) { modal.close(); render(); announce(value); }
function book(selected) {
  if (!account) { pendingBooking = selected; login(); return; }
  if (role!=='customer') return;
  if (!db.services.length) { announce('Chưa có dịch vụ để đặt.'); return; }
  const catalog = db.services.map(item=>'<label><input type="checkbox" name="service" value="'+esc(item.id)+'" '+(item.id===selected?'checked':'')+'>'+esc(item.name)+
    '<span class="price">'+price(item.price)+'</span></label>').join('');
  const workers = option('','Tự chọn nhân viên rảnh')+db.staff.map(person=>option(person.id,person.name)).join('');
  const slots = Array.from({length:19},(_,index)=>showTime(9*60+30*index)).map(time=>option(time,time)).join('');
  showModal('Đặt lịch hẹn','<fieldset class="checks"><legend>Dịch vụ</legend>'+catalog+'</fieldset><div class="form-grid"><label>Ngày hẹn<input type="date" name="date" min="'+day()+'" value="'+relative(1)+'" required></label>'+
    '<label>Giờ bắt đầu<select name="time">'+slots+'</select></label></div><label>Nhân viên<select name="staff">'+workers+'</select></label>'+
    '<div class="summary" id="book-total" aria-live="polite"></div><span class="muted">Đặt trước ít nhất 6 giờ. Khung giờ demo 09:00–19:00.</span>','Xác nhận đặt lịch',async data=>{
    const result = await applyAction('book', {...Object.fromEntries(data), services:data.getAll('service')});
    location.hash='history';
    finish(result);
  });
  function totalPreview() {
    const form = modal.querySelector('form');
    const picked = new FormData(form).getAll('service');
    const chosen = db.services.filter(item=>picked.includes(item.id));
    modal.querySelector('#book-total').textContent = 'Tổng '+price(chosen.reduce((sum,item)=>sum+item.price,0))+
      ' · '+chosen.reduce((sum,item)=>sum+item.duration,0)+' phút';
  }
  modal.querySelector('form').addEventListener('change',totalPreview);
  totalPreview();
}
function edit(type, key) {
  const service = type==='catalog';
  const items = service?db.services:db.staff;
  const row = items.find(item=>item.id===key);
  const fields = '<label>Tên '+(service?'dịch vụ':'nhân viên')+'<input name="name" maxlength="'+(service?15:80)+'" value="'+esc(row?.name)+'" required></label>'+
    (service?'<label>Nhóm dịch vụ<select name="category">'+categories.map(item=>option(item,item)).join('')+'</select></label>'+
    '<div class="form-grid"><label>Giá (VND)<input type="number" name="price" min="1" max="100000000" value="'+esc(row?.price)+'" required></label>'+
    '<label>Thời lượng (phút)<input type="number" name="duration" min="1" max="600" value="'+esc(row?.duration)+'" required></label></div>'
    :'<label>Vị trí<input name="position" maxlength="80" value="'+esc(row?.position)+'" required></label>');
  showModal((row?'Sửa ':'Thêm ')+(service?'dịch vụ':'nhân viên'),fields,'Lưu',async data=>{
    const values = Object.fromEntries(data);
    if (service) { values.price = Number(values.price); values.duration = Number(values.duration); }
    finish(await applyAction('edit', {...values, type, id:key}));
  });
  if (service && row) modal.querySelector('[name=category]').value = row.category;
}
function remove(type,key) {
  const service = type==='catalog';
  const items = service?db.services:db.staff;
  const row = items.find(item=>item.id===key);
  if (!row) return;
  showModal('Xóa mục này?','<p>'+esc(row.name)+'</p>','Xóa',async ()=>{
    finish(await applyAction('remove', {type, id:key}));
  });
}
function login() {
  showModal('Đăng nhập',
    '<label>Tên đăng nhập hoặc email<input name="identity" autocomplete="username" maxlength="254" required></label>'+
    '<label>Mật khẩu<input type="password" name="password" autocomplete="current-password" maxlength="128" required></label>',
    'Đăng nhập', data => authenticate('/api/login', data, 'Đã đăng nhập.'),
    authOptions('register','Tạo tài khoản khách hàng'));
}
function register() {
  showModal('Đăng ký khách hàng',
    '<label>Họ tên<input name="name" autocomplete="name" maxlength="50" required></label>'+
    '<div class="form-grid"><label>Tên đăng nhập<input name="username" autocomplete="username" minlength="3" maxlength="24" required></label>'+
    '<label>Email<input name="email" type="email" autocomplete="email" maxlength="254" required></label></div>'+
    '<label>Mật khẩu<input name="password" type="password" autocomplete="new-password" minlength="8" maxlength="128" required></label>'+
    '<small class="muted">Dùng ít nhất 8 ký tự.</small>',
    'Tạo tài khoản', data => authenticate('/api/register', data, 'Đã tạo tài khoản khách hàng.'),
    authOptions('login','Đã có tài khoản? Đăng nhập'));
}

function authOptions(action, label) {
  const google = googleReady
    ? '<a class="btn outline google-option" href="/auth/google">Tiếp tục với Google</a>'
    : '<button type="button" class="btn outline google-option" disabled>Tiếp tục với Google</button><small class="muted">Google cần được cấu hình trên máy chủ.</small>';
  return '<div class="auth-options">'+google+'<button type="button" class="text-button" data-action="'+action+'">'+label+'</button></div>';
}

function profile() {
  showModal('Tài khoản',
    '<div class="form-stack"><strong>'+esc(account.name)+'</strong><span>'+esc(account.email)+'</span><span>'+roleNames[role]+'</span>'+
    (role === 'customer' && googleReady
      ? (account.googleLinked ? '<span class="muted">Đã liên kết Google</span>' : '<a class="btn outline" href="/auth/google?link=1">Liên kết Google</a>')
      : '')+'</div>');
}

async function authenticate(path, data, notice) {
  setState(await request(path, Object.fromEntries(data)));
  goToRoleHome();
  finish(notice);
  const selected = pendingBooking;
  pendingBooking = null;
  if (selected !== null && role === 'customer') book(selected);
}

document.addEventListener('click',async event=>{
  const control = event.target.closest('[data-action]');
  if (!control) return;
  const action = control.dataset.action;
  const key = control.dataset.id || '';
  if (action==='close') modal.close();
  if (action==='login') login();
  if (action==='register') register();
  if (action==='profile' && account) profile();
  if (action==='logout') {
    try {
      setState(await request('/api/logout', {}));
      goToRoleHome();
      render();
      announce('Đã đăng xuất.');
    } catch (error) { announce(error.message); }
  }
  if (action==='book') book(key);
  if (action==='category') {
    category = key;
    app.querySelectorAll('[data-action=category]').forEach(pill=>pill.setAttribute('aria-pressed',String(pill.dataset.id===category)));
    document.querySelector('#service-cards').innerHTML = serviceCards();
  }
  if (action==='edit' && role==='manager') edit(...key.split('|'));
  if (action==='remove' && role==='manager') remove(...key.split('|'));
  if (action==='change' && role==='staff') {
    const [bookingId,state] = key.split('|');
    control.disabled = true;
    try {
      const result = await applyAction('change', {id:bookingId, status:state});
      renderBookings();
      announce(result);
    } catch (error) { announce(error.message); }
    finally { control.disabled = false; }
  }
  if (action==='cancel' && role==='customer') {
    const booking = db.appointments.find(item=>item.id===key);
    if (!booking) return;
    showModal('Hủy lịch hẹn?','<p>'+esc(booking.description)+' · '+showDay(booking.date)+' · '+showTime(booking.start)+'</p>','Xác nhận hủy',async ()=>{
      finish(await applyAction('cancel', {id:key}));
    });
  }
});
modal.addEventListener('close',()=>{ if (!modal.open) pendingBooking = null; });
window.addEventListener('hashchange',()=>{render();window.scrollTo(0,0);});

async function initialize() {
  try {
    setState(await request('/api/state'));
    const googleStatus = new URLSearchParams(location.search).get('google');
    if (googleStatus) {
      window.history.replaceState(null, '', '/' + location.hash);
      const notices = {
        success:'Đã xác thực với Google.',
        failed:'Không thể đăng nhập Google. Hãy thử lại.',
        unavailable:'Google cần được cấu hình trên máy chủ.',
        already:'Email này đã có tài khoản. Đăng nhập bằng mật khẩu rồi chọn Liên kết Google.',
        mismatch:'Hãy chọn tài khoản Google có cùng email với tài khoản salon.'
      };
      announce(notices[googleStatus] || notices.failed);
    }
    render();
  } catch {
    app.innerHTML = '<section class="workspace">'+message('Không kết nối được máy chủ. Hãy mở website bằng file run-website.bat.')+'</section>';
  }
}
initialize();
