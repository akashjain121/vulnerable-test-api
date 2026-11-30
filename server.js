const express = require('express');
const { Pool } = require('pg');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

const app = express();
app.use(express.json());
app.use(cors());
app.use(cookieParser());

const JWT_SECRET = 'super_secret_key_change_in_production';

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

// ==========================================
// DATABASE SETUP & SEEDING
// ==========================================
async function initDb() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        password TEXT NOT NULL,
        phone TEXT,
        address TEXT,
        role TEXT DEFAULT 'user'
      );
      CREATE TABLE IF NOT EXISTS products (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT,
        price DECIMAL(10, 2) NOT NULL
      );
      CREATE TABLE IF NOT EXISTS orders (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id),
        total DECIMAL(10, 2) NOT NULL,
        status TEXT DEFAULT 'Processing',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS order_items (
        id SERIAL PRIMARY KEY,
        order_id INTEGER REFERENCES orders(id),
        product_name TEXT,
        quantity INTEGER,
        price DECIMAL(10, 2)
      );
    `);

    const res = await pool.query('SELECT COUNT(*) FROM users');
    if (parseInt(res.rows[0].count) === 0) {
      // Create Users
      const adminHash = await bcrypt.hash('admin123', 10);
      const aliceHash = await bcrypt.hash('alice123', 10);
      const bobHash = await bcrypt.hash('bob123', 10);

      await pool.query(`
        INSERT INTO users (email, password, phone, address, role) VALUES
        ('admin@vulnshop.com', $1, '555-0000', '1 Admin Way', 'admin'),
        ('alice@example.com', $2, '555-1234', '123 Alice St', 'user'),
        ('bob@example.com', $3, '555-9876', '456 Bob Ave', 'user');
      `, [adminHash, aliceHash, bobHash]);

      // Create Products
      await pool.query(`
        INSERT INTO products (name, description, price) VALUES
        ('MacBook Pro 16"', 'M3 Max, 64GB RAM', 3499.99),
        ('Sony WH-1000XM5', 'Noise Cancelling Headphones', 399.99),
        ('Mechanical Keyboard', 'RGB, Cherry MX Switches', 149.99),
        ('Logitech MX Master 3', 'Ergonomic Wireless Mouse', 99.99);
      `);

      // Create Orders
      // Order 1 for Alice (user_id 2)
      await pool.query(`
        INSERT INTO orders (user_id, total, status) VALUES (2, 3899.98, 'Shipped');
      `);
      await pool.query(`
        INSERT INTO order_items (order_id, product_name, quantity, price) VALUES
        (1, 'MacBook Pro 16"', 1, 3499.99),
        (1, 'Sony WH-1000XM5', 1, 399.99);
      `);

      // Order 2 for Bob (user_id 3)
      await pool.query(`
        INSERT INTO orders (user_id, total, status) VALUES (3, 249.98, 'Processing');
      `);
      await pool.query(`
        INSERT INTO order_items (order_id, product_name, quantity, price) VALUES
        (2, 'Mechanical Keyboard', 1, 149.99),
        (2, 'Logitech MX Master 3', 1, 99.99);
      `);
    }
  } catch (err) {
    console.error('DB Init Error:', err);
  }
}
initDb();

// ==========================================
// AUTHENTICATION MIDDLEWARE
// ==========================================
const authenticate = (req, res, next) => {
  const token = req.cookies.token;
  if (!token) return res.status(401).json({ error: 'Unauthorized' });
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded; // { id, role }
    next();
  } catch (err) {
    res.status(401).json({ error: 'Invalid token' });
  }
};

// ==========================================
// FRONTEND UI (HTML/CSS/JS)
// ==========================================
app.get(['/', '/login', '/profile', '/orders', '/admin', '/order-details'], (req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>VulnShop</title>
      <style>
        body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; margin: 0; background: #eaeded; }
        .navbar { background: #131921; color: white; padding: 15px 20px; display: flex; justify-content: space-between; align-items: center; }
        .navbar a { color: white; text-decoration: none; margin-left: 20px; font-weight: bold; }
        .container { max-width: 1000px; margin: 20px auto; padding: 20px; background: white; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); }
        .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 20px; }
        .product { border: 1px solid #ddd; padding: 15px; border-radius: 5px; text-align: center; }
        .product h3 { margin: 10px 0; font-size: 18px; }
        .product .price { color: #B12704; font-size: 20px; font-weight: bold; }
        .btn { background: #f0c14b; border: 1px solid #a88734; padding: 8px 15px; border-radius: 4px; cursor: pointer; margin-top: 10px; font-weight: bold; }
        .btn:hover { background: #ddb347; }
        .order-box { border: 1px solid #ddd; margin-bottom: 15px; border-radius: 5px; }
        .order-header { background: #f3f3f3; padding: 10px; display: flex; justify-content: space-between; border-bottom: 1px solid #ddd; font-size: 14px; }
        .order-body { padding: 15px; }
        input, select { padding: 8px; margin: 5px 0; width: 100%; box-sizing: border-box; }
      </style>
    </head>
    <body>
      <div class="navbar">
        <h2><a href="/">VulnShop</a></h2>
        <div id="nav-links">
          <a href="/">Products</a>
          <a href="/profile">Profile</a>
          <a href="/orders">My Orders</a>
          <a href="/admin">Admin</a>
          <a href="#" onclick="logout()">Logout</a>
        </div>
      </div>
      <div class="container" id="app"></div>

      <script>
        // Simple Router
        const path = window.location.pathname;
        const app = document.getElementById('app');

        async function fetchApi(endpoint, options = {}) {
          const res = await fetch(endpoint, { ...options, credentials: 'same-origin' });
          return await res.json();
        }

        function logout() {
          document.cookie = "token=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;";
          window.location.href = '/login';
        }

        async function init() {
          if (path === '/login') return renderLogin();
          if (path === '/') return renderProducts();
          if (path === '/profile') return renderProfile();
          if (path === '/orders') return renderOrders();
          if (path === '/admin') return renderAdmin();
        }

        // --- RENDERERS ---
        function renderLogin() {
          app.innerHTML = \`
            <h2>Login to VulnShop</h2>
            <input type="email" id="email" placeholder="Email (alice@example.com)">
            <input type="password" id="password" placeholder="Password (alice123)">
            <button class="btn" onclick="login()">Login</button>
          \`;
        }

        async function renderProducts() {
          const products = await fetchApi('/api/products');
          app.innerHTML = '<h2>Featured Products</h2><div class="grid">' + 
            products.map(p => \`
              <div class="product">
                <h3>\${p.name}</h3>
                <p>\${p.description}</p>
                <div class="price">$\${p.price}</div>
                <button class="btn" onclick="addToCart(\${p.id})">Add to Cart</button>
              </div>
            \`).join('') + '</div>';
        }

        async function renderProfile() {
          // VULNERABILITY: Fetches based on URL ID without verifying session
          const urlParams = new URLSearchParams(window.location.search);
          const userId = urlParams.get('id') || 2; // Defaults to Alice (2)
          
          const data = await fetchApi('/api/user/' + userId);
          if (data.error) return app.innerHTML = '<h2>Error: ' + data.error + '</h2>';

          app.innerHTML = \`
            <h2>My Profile</h2>
            <p><b>User ID:</b> \${data.id}</p>
            <p><b>Email:</b> \${data.email}</p>
            <p><b>Phone:</b> \${data.phone}</p>
            <p><b>Address:</b> \${data.address}</p>
          \`;
        }

        async function renderOrders() {
          const orders = await fetchApi('/api/orders');
          if (orders.error) return app.innerHTML = '<h2>Error: ' + orders.error + '</h2>';

          app.innerHTML = '<h2>My Orders</h2>' + 
            orders.map(o => \`
              <div class="order-box">
                <div class="order-header">
                  <span>Order #\${o.id}</span>
                  <span>Total: $\${o.total}</span>
                  <span>Status: \${o.status}</span>
                </div>
                <div class="order-body">
                  <a href="/order-details?id=\${o.id}">View Details</a>
                </div>
              </div>
            \`).join('');
        }

        async function renderAdmin() {
          // VULNERABILITY: Missing Admin role check
          const users = await fetchApi('/api/admin/users');
          if (users.error) return app.innerHTML = '<h2>Error: ' + users.error + '</h2>';

          app.innerHTML = '<h2>Admin Dashboard - All Users</h2><pre>' + JSON.stringify(users, null, 2) + '</pre>';
        }

        // --- ACTIONS ---
        async function login() {
          const email = document.getElementById('email').value;
          const password = document.getElementById('password').value;
          const res = await fetch('/api/login', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({email, password})
          });
          if (res.ok) window.location.href = '/orders';
          else alert('Login failed');
        }

        function addToCart(id) { alert('Added product ' + id + ' to cart!'); }

        // Handle Order Details routing
        if (path === '/order-details') {
          const urlParams = new URLSearchParams(window.location.search);
          const orderId = urlParams.get('id');
          fetchApi('/api/order/' + orderId).then(data => {
            if(data.error) return app.innerHTML = '<h2>' + data.error + '</h2>';
            app.innerHTML = \`
              <h2>Order #\${data.id} Details</h2>
              <p><b>Status:</b> \${data.status}</p>
              <p><b>Total:</b> $\${data.total}</p>
              <h3>Items:</h3>
              <ul>\${data.items.map(i => '<li>' + i.product_name + ' - $' + i.price + '</li>').join('')}</ul>
            \`;
          });
        } else {
          init();
        }
      </script>
    </body>
    </html>
  `);
});

// Serve the SPA for any other routes
app.get('/login', (req, res) => res.redirect('/'));
app.get('/profile', (req, res) => res.redirect('/'));
app.get('/orders', (req, res) => res.redirect('/'));
app.get('/admin', (req, res) => res.redirect('/'));
app.get('/order-details', (req, res) => res.redirect('/'));

// ==========================================
// BACKEND API ENDPOINTS
// ==========================================

app.post('/api/login', async (req, res) => {
  const { email, password } = req.body;
  try {
    const result = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
    if (result.rows.length > 0) {
      const user = result.rows[0];
      const valid = await bcrypt.compare(password, user.password);
      if (valid) {
        const token = jwt.sign({ id: user.id, role: user.role }, JWT_SECRET, { expiresIn: '1h' });
        // PRODUCTION STYLE COOKIE
        res.cookie('token', token, { httpOnly: true, sameSite: 'strict' });
        res.json({ success: true, role: user.role });
      } else {
        res.status(401).json({ error: 'Invalid credentials' });
      }
    } else {
      res.status(401).json({ error: 'User not found' });
    }
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/products', async (req, res) => {
  const result = await pool.query('SELECT * FROM products');
  res.json(result.rows);
});

// VULNERABILITY 1: IDOR - Any user can read any profile by changing the ID in the URL
app.get('/api/user/:id', authenticate, async (req, res) => {
  try {
    const result = await pool.query('SELECT id, email, phone, address, role FROM users WHERE id = $1', [req.params.id]);
    res.json(result.rows[0] || { error: 'User not found' });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// SECURE: Gets own orders
app.get('/api/orders', authenticate, async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM orders WHERE user_id = $1', [req.user.id]);
    res.json(result.rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// VULNERABILITY 2: IDOR - Any user can read any order by changing the Order ID
app.get('/api/order/:id', authenticate, async (req, res) => {
  try {
    const order = await pool.query('SELECT * FROM orders WHERE id = $1', [req.params.id]);
    if (order.rows.length === 0) return res.status(404).json({ error: 'Order not found' });
    
    const items = await pool.query('SELECT * FROM order_items WHERE order_id = $1', [req.params.id]);
    
    // No check if order.rows[0].user_id === req.user.id !!!
    res.json({ ...order.rows[0], items: items.rows });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// VULNERABILITY 3: BAC - Missing Admin Role Check
app.get('/api/admin/users', authenticate, async (req, res) => {
  try {
    // No check for if (req.user.role === 'admin') !!!
    const result = await pool.query('SELECT id, email, phone, address, role FROM users');
    res.json(result.rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => { console.log(`Server running on port ${PORT}`); });
