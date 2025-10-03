const express = require("express");
const session = require("express-session");
const path = require("path");
const mysql = require("mysql2/promise");
const QRCode = require("qrcode");

const app = express();
const PORT = process.env.PORT || 3000;

// ==========================
// Session setup
// ==========================
app.use(session({
  secret: "supersecretkey", // change this later
  resave: false,
  saveUninitialized: false
}));

// ==========================
// View engine & static
// ==========================
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, "public")));
app.use('/lib', express.static(path.join(__dirname, 'node_modules/html5-qrcode')));

// ==========================
// DB Connection
// ==========================
const pool = mysql.createPool({
  host: "localhost",
  user: "root",          // change with your user
  password: "password",  // change with your password
  database: "mydb",
});

// ==========================
// Helpers
// ==========================
function requireLogin(req, res, next) {
  if (!req.session.user) {
    return res.redirect("/login");
  }
  next();
}

// Mapping category to abbreviation for material codes
const categoryMap = {
  Beton: "BE",
  "Çimento": "CE",
  "Rërë": "RA",
  Solar: "SO",
  Dru: "DR",
  Metal: "ME",
};

// ==========================
// Modular routes
// ==========================
const arkaRoutes = require("./routes/arka")(pool);
app.use("/arka", requireLogin, arkaRoutes);

const materialetRoutes = require("./routes/materialet")(pool, categoryMap);
app.use("/materialet", requireLogin, materialetRoutes);

const furnizuesitRoutes = require("./routes/furnizuesit")(pool);
app.use("/furnizuesit", requireLogin, furnizuesitRoutes);

const faturaRoutes = require("./routes/fatura")(pool);
app.use("/fatura", requireLogin, faturaRoutes);

const inventoriRoutes = require("./routes/inventori")(pool);
app.use("/inventori", requireLogin, inventoriRoutes);

const bundlesRoutes = require("./routes/bundles")(pool);
app.use("/bundles", requireLogin, bundlesRoutes);

const scanRoutes = require("./routes/scan")(pool, QRCode);
app.use("/scan", requireLogin, scanRoutes);

const bcrypt = require("bcrypt");

// ==========================
// Login
// ==========================
app.get("/login", (req, res) => {
  res.render("auth/login", { title: "Login", error: null });
});

app.post("/login", async (req, res) => {
  const { username, password } = req.body;

  try {
    // 1) Find the user
    const [rows] = await pool.query(
      "SELECT * FROM users WHERE username = ?",
      [username]
    );

    if (rows.length === 0) {
      return res.render("auth/login", {
        title: "Login",
        error: "❌ Kredencialet janë të pasakta"
      });
    }

    const user = rows[0];

    // 2) Compare password with bcrypt
    const match = await bcrypt.compare(password, user.password);

    if (!match) {
      return res.render("auth/login", {
        title: "Login",
        error: "❌ Kredencialet janë të pasakta"
      });
    }

    // 3) Save session
    req.session.user = { id: user.id, username: user.username };
    return res.redirect("/");

  } catch (err) {
    console.error(err);
    res.status(500).send("❌ Database error");
  }
});

app.get("/logout", (req, res) => {
  req.session.destroy(() => res.redirect("/login"));
});

// Make session user available in all views
app.use((req, res, next) => {
  res.locals.user = req.session.user || null;
  next();
});

// ==========================
// Home → Arka stats
// ==========================
app.get("/", async (req, res) => {
  try {
    const [issuedTodayRows] = await pool.query(`
      SELECT COALESCE(SUM(Vlera_total), 0) AS ShiturSot
      FROM fatura
      WHERE DATE(Data) = CURDATE()
    `);

    const [receivedTodayRows] = await pool.query(`
      SELECT COALESCE(SUM(NewPaguar), 0) AS MarreSot
      FROM fatura_paguar_log
      WHERE DATE(ChangedAt) = CURDATE()
    `);

    const [outstandingRows] = await pool.query(`
      SELECT COALESCE(SUM(Vlera_total - Paguar), 0) AS EndePerTuMarre
      FROM fatura
    `);

    const shiturSot = parseFloat(issuedTodayRows[0].ShiturSot) || 0;
    const marreSot = parseFloat(receivedTodayRows[0].MarreSot) || 0;
    const levizjaTotale = shiturSot + marreSot;
    const endePerTuMarre = parseFloat(outstandingRows[0].EndePerTuMarre) || 0;

    res.render("home", {
      title: "Arka",
      stats: {
        shiturSot: Math.round(shiturSot),
        marreSot: Math.round(marreSot),
        levizjaTotale: Math.round(levizjaTotale),
        endePerTuMarre: Math.round(endePerTuMarre),
      }
    });
  } catch (err) {
    console.error(err);
    res.status(500).send("❌ Error loading arka stats");
  }
});

app.listen(PORT, () => {
  console.log(`✅ Server running at http://localhost:${PORT}`);
});
