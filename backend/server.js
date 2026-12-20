const express = require("express");
const cors = require("cors");
require("dotenv").config();

const helmet = require("helmet");
const { rateLimit } = require("express-rate-limit");
const pool = require("./db");

const authRoutes = require("./routes/auth");
const marksRoutes = require("./routes/marks");

const app = express();
const analyticsRoutes = require("./routes/analytics");
const gpaRoutes = require("./routes/gpa");
const frontend = process.env.FRONTEND_URL || "http://localhost:5173";
app.disable("x-powered-by");
app.use(helmet());
app.use(cors({ origin: frontend }));
app.use("/api", rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "Too many requests. Please try again later." }
}));
app.use(express.json({ limit: "16kb" }));

app.use("/api/top12", require("./routes/top12"));
app.use("/api/auth", authRoutes);
app.use("/api/marks", marksRoutes);
app.use("/api/analytics", analyticsRoutes);
app.use("/api/analytics/gpa", gpaRoutes);
// Home route
app.get("/", (req, res) => {
    res.send("GradePredict Backend is Running!");
});

// Fetch all courses
app.get("/api/courses", async (req, res) => {
    try {
        const result = await pool.query(
            "SELECT * FROM courses ORDER BY course_code"
        );

        res.json(result.rows);
    } catch (error) {
        console.error(error.message);

        res.status(500).json({
            error: "Failed to fetch courses"
        });
    }
});

app.use((req, res) => res.status(404).json({ error: "Route not found" }));
app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.type === "entity.too.large")
        return res.status(413).json({ error: "Request body exceeds 16 KB" });
    if (err.type === "entity.parse.failed")
        return res.status(400).json({ error: "Invalid JSON" });
    if (err.status >= 400 && err.status < 500)
        return res.status(err.status).json({ error: "Invalid request" });
    console.error("Unhandled server error", err.name);
    res.status(500).json({ error: "Internal server error" });
});

// Start server
const HOST = process.env.HOST || "127.0.0.1";
const PORT = process.env.PORT || 5000;

app.listen(PORT, HOST, () => {
    console.log(`Server running on http://${HOST}:${PORT}`);
});
