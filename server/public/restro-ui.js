(function () {
  'use strict';

  var data = window.__MENU_DATA__ || {};
  var restaurant = data.restaurant || {};
  var items = data.items || [];
  var grouped = data.grouped || {};
  var tableNumber = data.tableNumber || 1;
  var apiBase = (window.__RESTRO_CFG__ && window.__RESTRO_CFG__.apiBase) || (location.origin + '/api');

  var cartKey = 'restro_cart_' + (restaurant._id || 'x') + '_' + tableNumber;
  var cart = JSON.parse(sessionStorage.getItem(cartKey) || '[]');
  var currentCat = '__all__';

  function saveCart() { sessionStorage.setItem(cartKey, JSON.stringify(cart)); }
  function fmtPrice(p) { return '₹' + Number(p).toFixed(0); }
  function totalQty() { return cart.reduce(function(s,i){ return s+i.qty; }, 0); }
  function totalAmt() { return cart.reduce(function(s,i){ return s+i.price*i.qty; }, 0); }

  /* ── Inject global CSS ── */
  function injectStyles() {
    var s = document.createElement('style');
    s.textContent = [
      'body{margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:#f4f4f4;color:#1a1a1a;padding-bottom:70px}',
      '#rui-header{background:#111;color:#fff;text-align:center;padding:14px 16px 10px}',
      '#rui-header h1{margin:0;font-size:20px;font-weight:800;letter-spacing:.5px}',
      '#rui-header .open-badge{display:inline-block;margin-top:6px;background:#22c55e;color:#fff;font-size:11px;font-weight:700;padding:3px 12px;border-radius:99px}',
      '#rui-cats{display:flex;gap:8px;overflow-x:auto;padding:10px 12px;background:#fff;border-bottom:1px solid #eee;scrollbar-width:none}',
      '#rui-cats::-webkit-scrollbar{display:none}',
      '#rui-cats button{flex-shrink:0;padding:6px 16px;border-radius:99px;border:1.5px solid #ddd;background:#fff;font-size:12px;font-weight:600;color:#555;cursor:pointer;white-space:nowrap;transition:all .2s}',
      '#rui-cats button.active{background:#111;color:#fff;border-color:#111}',
      '#rui-menu{padding:10px 12px}',
      '.rui-section-title{font-size:14px;font-weight:800;color:#111;margin:14px 0 8px;display:flex;align-items:center;justify-content:space-between}',
      '.rui-section-title span{font-size:11px;font-weight:500;color:#888}',
      '.rui-card{background:#fff;border-radius:12px;padding:14px 14px 14px 14px;display:flex;gap:12px;align-items:flex-start;margin-bottom:10px;box-shadow:0 1px 4px rgba(0,0,0,.07)}',
      '.rui-card-left{flex:1;min-width:0}',
      '.rui-veg-icon{width:16px;height:16px;border:1.5px solid #22c55e;border-radius:2px;display:inline-flex;align-items:center;justify-content:center;margin-bottom:4px;flex-shrink:0}',
      '.rui-veg-icon.non-veg{border-color:#ef4444}',
      '.rui-veg-dot{width:8px;height:8px;border-radius:50%;background:#22c55e}',
      '.rui-veg-dot.non-veg{background:#ef4444}',
      '.rui-card-name{font-size:14px;font-weight:700;margin:2px 0 4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.rui-card-desc{font-size:12px;color:#777;margin:0 0 8px;line-height:1.4;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}',
      '.rui-card-price{font-size:14px;font-weight:700;color:#111}',
      '.rui-card-img{width:80px;height:80px;border-radius:10px;object-fit:cover;flex-shrink:0;background:#eee}',
      '.rui-card-img-placeholder{width:80px;height:80px;border-radius:10px;background:#f0f0f0;flex-shrink:0;display:flex;align-items:center;justify-content:center;font-size:28px}',
      '.rui-add-btn{display:inline-flex;align-items:center;gap:2px;margin-top:8px;padding:5px 14px;border:1.5px solid #111;border-radius:8px;background:#fff;color:#111;font-size:12px;font-weight:700;cursor:pointer;transition:all .15s}',
      '.rui-add-btn:hover{background:#111;color:#fff}',
      '.rui-qty-ctrl{display:inline-flex;align-items:center;gap:8px;margin-top:8px;border:1.5px solid #111;border-radius:8px;overflow:hidden}',
      '.rui-qty-ctrl button{width:28px;height:28px;border:none;background:#fff;font-size:16px;font-weight:700;cursor:pointer;color:#111}',
      '.rui-qty-ctrl span{font-size:13px;font-weight:700;min-width:16px;text-align:center}',
      /* bottom nav */
      '#rui-bottom-nav{position:fixed;bottom:0;left:0;right:0;background:#111;display:flex;z-index:1000}',
      '#rui-bottom-nav button{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:10px 4px;border:none;background:transparent;color:#fff;font-size:10px;font-weight:600;cursor:pointer;gap:3px;opacity:.7;transition:opacity .2s}',
      '#rui-bottom-nav button:hover,#rui-bottom-nav button.active{opacity:1}',
      '#rui-bottom-nav .cart-btn{position:relative}',
      '#rui-cart-badge{position:absolute;top:4px;right:18px;background:#ef4444;color:#fff;font-size:9px;font-weight:800;border-radius:99px;padding:1px 5px;display:none}',
      /* cart panel */
      '#rui-cart-overlay{position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:2000;display:none;align-items:flex-end;justify-content:center}',
      '#rui-cart-panel{background:#fff;width:100%;max-height:85vh;border-radius:16px 16px 0 0;display:flex;flex-direction:column;overflow:hidden}',
      '#rui-cart-head{padding:16px;border-bottom:1px solid #eee;display:flex;justify-content:space-between;align-items:center}',
      '#rui-cart-head h3{margin:0;font-size:16px;font-weight:800}',
      '#rui-cart-close{background:none;border:none;font-size:22px;cursor:pointer;color:#333}',
      '#rui-cart-items{flex:1;overflow-y:auto;padding:0 16px}',
      '.rui-ci-row{display:flex;align-items:center;padding:12px 0;border-bottom:1px solid #f0f0f0;gap:8px}',
      '.rui-ci-name{flex:1;font-size:13px;font-weight:600}',
      '.rui-ci-qc{display:flex;align-items:center;gap:6px}',
      '.rui-ci-qc button{width:26px;height:26px;border-radius:50%;border:1.5px solid #ddd;background:#fff;font-size:14px;cursor:pointer;line-height:1}',
      '.rui-ci-qc span{font-size:13px;font-weight:700;min-width:18px;text-align:center}',
      '.rui-ci-price{font-size:13px;font-weight:700;min-width:46px;text-align:right}',
      '#rui-cart-foot{padding:16px;border-top:1px solid #eee}',
      '#rui-cart-total{font-size:15px;font-weight:700;margin-bottom:12px;display:flex;justify-content:space-between}',
      '#rui-place-order-btn{width:100%;padding:14px;background:#111;color:#fff;border:none;border-radius:12px;font-size:15px;font-weight:800;cursor:pointer}',
      /* order modal */
      '#rui-order-overlay{position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:3000;display:none;align-items:center;justify-content:center}',
      '#rui-order-modal{background:#fff;width:90%;max-width:380px;border-radius:16px;padding:24px;position:relative}',
      '#rui-order-modal h3{margin:0 0 20px;font-size:17px;font-weight:800}',
      '.rui-field{margin-bottom:14px}',
      '.rui-field label{display:block;font-size:12px;font-weight:700;color:#555;margin-bottom:6px}',
      '.rui-field input,.rui-field select{width:100%;padding:10px 12px;border:1.5px solid #ddd;border-radius:10px;font-size:14px;box-sizing:border-box;outline:none}',
      '.rui-field input:focus,.rui-field select:focus{border-color:#111}',
      '#rui-submit-btn{width:100%;padding:14px;background:#111;color:#fff;border:none;border-radius:12px;font-size:15px;font-weight:800;cursor:pointer;margin-top:4px}',
      '#rui-modal-close{position:absolute;top:14px;right:16px;background:none;border:none;font-size:22px;cursor:pointer}',
      /* toast */
      '#rui-toast{position:fixed;bottom:80px;left:50%;transform:translateX(-50%) translateY(10px);background:rgba(0,0,0,.85);color:#fff;padding:10px 22px;border-radius:24px;font-size:13px;font-weight:600;z-index:9999;opacity:0;transition:opacity .3s,transform .3s;pointer-events:none}',
      '#rui-toast.show{opacity:1;transform:translateX(-50%) translateY(0)}',
      /* table badge */
      '#rui-table-badge{position:fixed;top:10px;left:10px;background:rgba(0,0,0,.7);color:#fff;font-size:11px;font-weight:700;padding:4px 12px;border-radius:99px;z-index:100}'
    ].join('');
    document.head.appendChild(s);
  }

  /* ── Toast ── */
  function showToast(msg) {
    var t = document.getElementById('rui-toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._t);
    t._t = setTimeout(function(){ t.classList.remove('show'); }, 2200);
  }

  /* ── Header ── */
  function buildHeader() {
    var h = document.createElement('div');
    h.id = 'rui-header';
    h.innerHTML = '<h1>' + (restaurant.name || 'Restaurant') + '</h1>' +
      '<div class="open-badge">● Open Now</div>';
    document.body.appendChild(h);
  }

  /* ── Table badge ── */
  function buildTableBadge() {
    if (!tableNumber) return;
    var b = document.createElement('div');
    b.id = 'rui-table-badge';
    b.textContent = 'Table ' + tableNumber;
    document.body.appendChild(b);
  }

  /* ── Category tabs ── */
  function buildCats() {
    var wrap = document.createElement('div');
    wrap.id = 'rui-cats';

    var allBtn = makeBtn('All', '__all__');
    allBtn.classList.add('active');
    wrap.appendChild(allBtn);

    Object.keys(grouped).forEach(function(cat) {
      wrap.appendChild(makeBtn(cat.charAt(0).toUpperCase() + cat.slice(1), cat));
    });

    document.body.appendChild(wrap);
  }

  function makeBtn(label, cat) {
    var btn = document.createElement('button');
    btn.textContent = label;
    btn.dataset.cat = cat;
    btn.onclick = function() {
      document.querySelectorAll('#rui-cats button').forEach(function(b){ b.classList.remove('active'); });
      btn.classList.add('active');
      currentCat = cat;
      renderMenu();
    };
    return btn;
  }

  /* ── Menu ── */
  function buildMenuContainer() {
    var wrap = document.createElement('div');
    wrap.id = 'rui-menu';
    document.body.appendChild(wrap);
  }

  function renderMenu() {
    var wrap = document.getElementById('rui-menu');
    wrap.innerHTML = '';

    var cats = currentCat === '__all__' ? Object.keys(grouped) : [currentCat];

    cats.forEach(function(cat) {
      var catItems = grouped[cat] || [];
      if (!catItems.length) return;

      var section = document.createElement('div');
      var title = document.createElement('div');
      title.className = 'rui-section-title';
      title.innerHTML = cat.charAt(0).toUpperCase() + cat.slice(1) +
        '<span>' + catItems.length + ' item' + (catItems.length > 1 ? 's' : '') + '</span>';
      section.appendChild(title);

      catItems.forEach(function(item) {
        section.appendChild(buildCard(item));
      });

      wrap.appendChild(section);
    });
  }

  function buildCard(item) {
    var card = document.createElement('div');
    card.className = 'rui-card';

    var left = document.createElement('div');
    left.className = 'rui-card-left';

    var isVeg = item.isVeg !== false;
    var iconBox = document.createElement('div');
    iconBox.className = 'rui-veg-icon' + (isVeg ? '' : ' non-veg');
    var dot = document.createElement('div');
    dot.className = 'rui-veg-dot' + (isVeg ? '' : ' non-veg');
    iconBox.appendChild(dot);

    var name = document.createElement('div');
    name.className = 'rui-card-name';
    name.textContent = item.name;

    var price = document.createElement('div');
    price.className = 'rui-card-price';
    price.textContent = fmtPrice(item.price);

    left.appendChild(iconBox);
    left.appendChild(name);

    if (item.description) {
      var desc = document.createElement('div');
      desc.className = 'rui-card-desc';
      desc.textContent = item.description;
      left.appendChild(desc);
    }

    left.appendChild(price);

    // qty control
    var qtyWrap = document.createElement('div');
    qtyWrap.id = 'rui-qc-' + item._id;
    refreshQtyControl(qtyWrap, item);
    left.appendChild(qtyWrap);

    card.appendChild(left);

    // image
    if (item.image) {
      var img = document.createElement('img');
      img.className = 'rui-card-img';
      img.src = item.image;
      img.alt = item.name;
      img.onerror = function(){ this.style.display='none'; };
      card.appendChild(img);
    } else {
      var ph = document.createElement('div');
      ph.className = 'rui-card-img-placeholder';
      ph.textContent = isVeg ? '🥗' : '🍖';
      card.appendChild(ph);
    }

    return card;
  }

  function refreshQtyControl(wrap, item) {
    wrap.innerHTML = '';
    var cartItem = cart.find(function(c){ return c.id === item._id; });
    if (!cartItem) {
      var addBtn = document.createElement('button');
      addBtn.className = 'rui-add-btn';
      addBtn.textContent = '+ Add';
      addBtn.onclick = function() { addToCart(item); };
      wrap.appendChild(addBtn);
    } else {
      var ctrl = document.createElement('div');
      ctrl.className = 'rui-qty-ctrl';
      var minus = document.createElement('button');
      minus.textContent = '−';
      minus.onclick = function() { changeQty(item, -1); };
      var qty = document.createElement('span');
      qty.textContent = cartItem.qty;
      var plus = document.createElement('button');
      plus.textContent = '+';
      plus.onclick = function() { changeQty(item, 1); };
      ctrl.appendChild(minus);
      ctrl.appendChild(qty);
      ctrl.appendChild(plus);
      wrap.appendChild(ctrl);
    }
  }

  function refreshAllQtyControls() {
    items.forEach(function(item) {
      var wrap = document.getElementById('rui-qc-' + item._id);
      if (wrap) refreshQtyControl(wrap, item);
    });
  }

  /* ── Cart logic ── */
  function addToCart(item) {
    var ex = cart.find(function(c){ return c.id === item._id; });
    if (ex) ex.qty++; else cart.push({ id: item._id, name: item.name, price: item.price, qty: 1 });
    saveCart(); updateBadge(); refreshAllQtyControls();
    showToast(item.name + ' added to cart');
  }

  function changeQty(item, delta) {
    var idx = cart.findIndex(function(c){ return c.id === item._id; });
    if (idx === -1) return;
    cart[idx].qty += delta;
    if (cart[idx].qty <= 0) cart.splice(idx, 1);
    saveCart(); updateBadge(); refreshAllQtyControls();
    if (document.getElementById('rui-cart-overlay').style.display === 'flex') renderCartItems();
  }

  function updateBadge() {
    var b = document.getElementById('rui-cart-badge');
    var n = totalQty();
    b.textContent = n;
    b.style.display = n > 0 ? 'block' : 'none';
  }

  /* ── Cart panel ── */
  function buildCartPanel() {
    var overlay = document.createElement('div');
    overlay.id = 'rui-cart-overlay';
    overlay.onclick = function(e){ if(e.target===overlay) closeCart(); };

    var panel = document.createElement('div');
    panel.id = 'rui-cart-panel';

    var head = document.createElement('div');
    head.id = 'rui-cart-head';
    head.innerHTML = '<h3>Cart · Table ' + tableNumber + '</h3>' +
      '<button id="rui-cart-close">✕</button>';
    panel.appendChild(head);

    var itemsDiv = document.createElement('div');
    itemsDiv.id = 'rui-cart-items';
    panel.appendChild(itemsDiv);

    var foot = document.createElement('div');
    foot.id = 'rui-cart-foot';
    foot.innerHTML = '<div id="rui-cart-total"><span>Total</span><span></span></div>' +
      '<button id="rui-place-order-btn">Proceed to Order</button>';
    panel.appendChild(foot);

    overlay.appendChild(panel);
    document.body.appendChild(overlay);

    document.getElementById('rui-cart-close').onclick = closeCart;
    document.getElementById('rui-place-order-btn').onclick = openOrderModal;
  }

  function openCart() {
    renderCartItems();
    document.getElementById('rui-cart-overlay').style.display = 'flex';
  }
  function closeCart() { document.getElementById('rui-cart-overlay').style.display = 'none'; }

  function renderCartItems() {
    var list = document.getElementById('rui-cart-items');
    var totalEl = document.querySelector('#rui-cart-total span:last-child');
    list.innerHTML = '';
    if (!cart.length) {
      list.innerHTML = '<p style="text-align:center;color:#aaa;padding:30px 0">Your cart is empty</p>';
      totalEl.textContent = fmtPrice(0);
      return;
    }
    cart.forEach(function(c, idx) {
      var row = document.createElement('div');
      row.className = 'rui-ci-row';
      row.innerHTML = '<div class="rui-ci-name">' + c.name + '</div>' +
        '<div class="rui-ci-qc">' +
          '<button data-i="' + idx + '" data-d="-1">−</button>' +
          '<span>' + c.qty + '</span>' +
          '<button data-i="' + idx + '" data-d="1">+</button>' +
        '</div>' +
        '<div class="rui-ci-price">' + fmtPrice(c.price * c.qty) + '</div>';
      row.querySelectorAll('button').forEach(function(btn){
        btn.onclick = function(){
          var i = +btn.dataset.i, d = +btn.dataset.d;
          cart[i].qty += d;
          if (cart[i].qty <= 0) cart.splice(i, 1);
          saveCart(); updateBadge(); refreshAllQtyControls(); renderCartItems();
        };
      });
      list.appendChild(row);
    });
    totalEl.textContent = fmtPrice(totalAmt());
  }

  /* ── Order modal ── */
  function buildOrderModal() {
    var overlay = document.createElement('div');
    overlay.id = 'rui-order-overlay';
    overlay.innerHTML =
      '<div id="rui-order-modal">' +
        '<button id="rui-modal-close">✕</button>' +
        '<h3>Confirm Order</h3>' +
        '<div class="rui-field"><label>Your Name</label><input id="ord-name" type="text" placeholder="e.g. Rahul"></div>' +
        '<div class="rui-field"><label>Phone Number</label><input id="ord-phone" type="tel" placeholder="10-digit mobile"></div>' +
        '<button id="rui-submit-btn">Place Order</button>' +
      '</div>';
    document.body.appendChild(overlay);
    document.getElementById('rui-modal-close').onclick = closeOrderModal;
    document.getElementById('rui-submit-btn').onclick = submitOrder;
  }

  function openOrderModal() {
    if (!cart.length) { showToast('Cart is empty'); return; }
    closeCart();
    document.getElementById('rui-order-overlay').style.display = 'flex';
  }
  function closeOrderModal() { document.getElementById('rui-order-overlay').style.display = 'none'; }

  function submitOrder() {
    var name = document.getElementById('ord-name').value.trim();
    var phone = document.getElementById('ord-phone').value.trim();
    var pay = 'pay-later';
    if (!name) { showToast('Please enter your name'); return; }
    if (!/^[6-9]\d{9}$/.test(phone)) { showToast('Enter a valid 10-digit phone'); return; }
    var btn = document.getElementById('rui-submit-btn');
    btn.disabled = true; btn.textContent = 'Placing…';
    fetch(apiBase + '/orders/place', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        restaurantId: restaurant._id,
        tableNumber: tableNumber,
        items: cart.map(function(c){ return { menuItemId: c.id, quantity: c.qty }; }),
        paymentMode: pay,
        customerName: name,
        customerPhone: phone
      })
    })
    .then(function(r){
      if (!r.ok) return r.json().then(function(e){ throw new Error(e.message || 'Server error'); });
      return r.json();
    })
    .then(function(res){
      // API returns { order, session } on success (HTTP 201)
      if (res.order && res.order.orderNumber) {
        showToast('Order placed! #' + res.order.orderNumber);
        cart = []; saveCart(); updateBadge(); refreshAllQtyControls(); closeOrderModal();
      } else {
        showToast(res.message || 'Failed to place order');
      }
    })
    .catch(function(err){ showToast(err.message || 'Network error. Try again.'); })
    .finally(function(){ btn.disabled = false; btn.textContent = 'Place Order'; });

  }

  /* ── Bottom Nav ── */
  function buildBottomNav() {
    var nav = document.createElement('div');
    nav.id = 'rui-bottom-nav';
    nav.innerHTML =
      '<button onclick="alert(\'Orders feature coming soon\')">' +
        '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/></svg>' +
        'Orders' +
      '</button>' +
      '<button onclick="alert(\'Call waiter feature coming soon\')">' +
        '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 8h1a4 4 0 010 8h-1"/><path d="M2 8h16v9a4 4 0 01-4 4H6a4 4 0 01-4-4V8z"/><line x1="6" y1="1" x2="6" y2="4"/><line x1="10" y1="1" x2="10" y2="4"/><line x1="14" y1="1" x2="14" y2="4"/></svg>' +
        'Waiter' +
      '</button>' +
      '<button class="cart-btn" id="rui-nav-cart">' +
        '<span id="rui-cart-badge"></span>' +
        '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 001.98 1.61h9.72a2 2 0 001.98-1.61L23 6H6"/></svg>' +
        'Cart' +
      '</button>' +
      '<button onclick="alert(\'Pay feature coming soon\')">' +
        '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>' +
        'Pay' +
      '</button>' +
      '<button onclick="alert(\'Rate your experience feature coming soon\')">' +
        '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>' +
        'Rate' +
      '</button>';
    document.body.appendChild(nav);
    document.getElementById('rui-nav-cart').onclick = openCart;
  }

  /* ── Toast element ── */
  function buildToast() {
    var t = document.createElement('div');
    t.id = 'rui-toast';
    document.body.appendChild(t);
  }

  /* ── Init ── */
  function init() {
    injectStyles();
    buildTableBadge();
    buildHeader();
    buildCats();
    buildMenuContainer();
    renderMenu();
    buildCartPanel();
    buildOrderModal();
    buildBottomNav();
    buildToast();
    updateBadge();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
