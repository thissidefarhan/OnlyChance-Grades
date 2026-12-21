const authenticateToken = require("../middleware/authMiddleware");  
const jwt = require("jsonwebtoken");

const { rateLimit } = require("express-rate-limit");
const express = require("express");
const crypto = require("crypto");
const pool = require("../db");
const transporter = require('../otpMailer');
const router = express.Router();
router.use(require("./recovery"));
const bcrypt = require("bcryptjs");

router.post("/send-otp", async (req, res) => {
    try {
        const { rollNumber } = req.body || {};

        if (
            typeof rollNumber !== "string" ||
            !/^\d{9}$/.test(rollNumber)
        ) {
            return res.status(400).json({
                message: "Enter a valid 9-digit roll number"
            });
        }

        const response = {
            message: "If eligible, an OTP will be sent."
        };

        // Check student roster and registration status
        const student = await pool.query(
            `SELECT roll_number
             FROM student_roster
             WHERE roll_number = $1
             AND NOT EXISTS (
                 SELECT 1 FROM students
                 WHERE roll_number = $1
             )`,
            [rollNumber]
        );

        if (student.rows.length === 0) {
            return res.json(response);
        }

        // Generate OTP
        const otp = crypto.randomInt(100000, 1000000)
            .toString();

        // Protect OTP before storing
        const otpHash = crypto
            .createHmac("sha256", process.env.OTP_SECRET)
            .update(`${rollNumber}:${otp}`)
            .digest("hex");

        // Store OTP with expiry and resend cooldown
        const saved = await pool.query(
            `INSERT INTO email_verifications
             (roll_number, otp_hash, expires_at)
             VALUES ($1, $2, NOW() + INTERVAL '5 minutes')

             ON CONFLICT (roll_number)
             DO UPDATE SET
                 otp_hash = EXCLUDED.otp_hash,
                 expires_at = EXCLUDED.expires_at,
                 attempts = 0,
                 created_at = NOW()

             WHERE email_verifications.created_at
                 <= NOW() - INTERVAL '60 seconds'

             RETURNING roll_number`,
            [rollNumber, otpHash]
        );

        if (saved.rows.length === 0) {
            return res.json(response);
        }

        const email = `${rollNumber}@nitt.edu`;

        // Send OTP
        await transporter.sendMail({
            from: `"GradePredict" <${process.env.EMAIL_USER}>`,
            to: email,
            subject: "GradePredict - Email Verification",
            html: `
                <div style="font-family:Arial;
                    text-align:center;
                    padding:30px;">

                    <h1 style="color:#2563eb;">
                        GradePredict
                    </h1>

                    <h2>Verify your email</h2>

                    <p>Your verification code is</p>

                    <h1 style="letter-spacing:8px;
                        background:#f1f5f9;
                        padding:20px;">
                        ${otp}
                    </h1>

                    <p>Valid for 5 minutes.</p>
                    <p>Do not share this OTP with anyone.</p>

                </div>
            `
        });

        res.json(response);

    } catch (error) {
        console.error("OTP error:", error.message);

        res.status(500).json({
            message: "Unable to process OTP request"
        });
    }
});

router.post("/verify-otp", async (req, res) => {
    const { rollNumber, otp } = req.body || {};

    if (
        typeof rollNumber !== "string" ||
        !/^\d{9}$/.test(rollNumber) ||
        typeof otp !== "string" ||
        !/^\d{6}$/.test(otp)
    ) {
        return res.status(400).json({
            message: "Invalid roll number or OTP format"
        });
    }

    try {
        const otpHash = crypto
            .createHmac("sha256", process.env.OTP_SECRET)
            .update(`${rollNumber}:${otp}`)
            .digest("hex");

        // Generate a temporary registration token
        const registrationToken = crypto
            .randomBytes(32)
            .toString("hex");

        const tokenHash = crypto
            .createHash("sha256")
            .update(registrationToken)
            .digest("hex");

        // Verify OTP and update the record atomically
        const result = await pool.query(
            `UPDATE email_verifications
             SET
                attempts = CASE
                    WHEN otp_hash = $2 THEN 0
                    ELSE attempts + 1
                END,

                otp_hash = CASE
                    WHEN otp_hash = $2 THEN $3
                    ELSE otp_hash
                END,

                expires_at = CASE
                    WHEN otp_hash = $2
                    THEN NOW() + INTERVAL '10 minutes'
                    ELSE expires_at
                END

             WHERE roll_number = $1
             AND expires_at > NOW()
             AND attempts < 5
             AND otp_hash NOT LIKE 'verified:%'

             RETURNING otp_hash, attempts`,

            [
                rollNumber,
                otpHash,
                `verified:${tokenHash}`
            ]
        );

        if (result.rows.length === 0) {
            return res.status(400).json({
                message: "OTP expired, used or unavailable"
            });
        }

        const record = result.rows[0];

        if (record.otp_hash !== `verified:${tokenHash}`) {
            return res.status(400).json({
                message: "Incorrect OTP",
                attemptsRemaining: 5 - record.attempts
            });
        }

        return res.json({
            message: "OTP verified successfully",
            registrationToken
        });

    } catch (error) {
        console.error("Verification error:", error.message);

        return res.status(500).json({
            message: "OTP verification failed"
        });
    }
});

router.post("/register", async (req, res) => {
    const {
        rollNumber,
        password,
        registrationToken
    } = req.body || {};

    if (
        typeof rollNumber !== "string" ||
        !/^\d{9}$/.test(rollNumber) ||
        typeof password !== "string" ||
        typeof registrationToken !== "string" ||
        !/^[a-f0-9]{64}$/.test(registrationToken)
    ) {
        return res.status(400).json({
            message: "Invalid registration details"
        });
    }

    if (
        password.length < 12 ||
        Buffer.byteLength(password, "utf8") > 72
    ) {
        return res.status(400).json({
            message: "Password must be at least 12 characters and at most 72 bytes"
        });
    }

    let client;

    try {
        const tokenHash = crypto
            .createHash("sha256")
            .update(registrationToken)
            .digest("hex");

        const passwordHash = await bcrypt.hash(password, 12);

        // Older clients without a visible sharing choice stay private.
        const share = req.body.publicTop12 === true;
        if (share) await require("./top12").ensureSharingTable();
        client = await pool.connect();

        await client.query("BEGIN");

        // Verify and consume registration token
        const verification = await client.query(
            `DELETE FROM email_verifications
             WHERE roll_number = $1
             AND otp_hash = $2
             AND expires_at > NOW()
             RETURNING roll_number`,
            [rollNumber, `verified:${tokenHash}`]
        );

        if (verification.rows.length === 0) {
            await client.query("ROLLBACK");

            return res.status(400).json({
                message: "Invalid or expired registration token"
            });
        }

        // Fetch student details from roster
        const roster = await client.query(
            `SELECT full_name, batch_id, section
             FROM student_roster
             WHERE roll_number = $1`,
            [rollNumber]
        );

        if (roster.rows.length === 0) {
            await client.query("ROLLBACK");

            return res.status(400).json({
                message: "Student not found"
            });
        }

        const student = roster.rows[0];

        // Create student account
        const newStudent = await client.query(
            `INSERT INTO students
             (roll_number, full_name, email,
              password_hash, batch_id, section)
             VALUES ($1, $2, $3, $4, $5, $6)
             RETURNING student_id`,

            [
                rollNumber,
                student.full_name,
                `${rollNumber}@nitt.edu`,
                passwordHash,
                student.batch_id,
                student.section
            ]
        );

        const studentId = newStudent.rows[0].student_id;

        // Automatic subject enrollment
        const enrollment = await client.query(
            `INSERT INTO enrollments
             (student_id, group_id)

             SELECT $1, gg.group_id
             FROM grading_groups gg

             JOIN course_offerings co
             ON gg.offering_id = co.offering_id

             JOIN courses c
             ON co.course_id = c.course_id

             WHERE co.batch_id = $2
             AND co.semester = 1
             AND c.course_type = 'theory'
             AND (
                gg.group_name = $3
                OR gg.group_name = 'AB'
             )

             RETURNING enrollment_id`,

            [
                studentId,
                student.batch_id,
                student.section
            ]
        );

        if (enrollment.rowCount !== 5) {
            throw new Error("Unexpected enrollment count");
        }

        if (share) {
            await client.query(
                "INSERT INTO oc_public_top12 (student_id) VALUES ($1) ON CONFLICT DO NOTHING",
                [studentId]
            );
        }
        await client.query("COMMIT");

        return res.status(201).json({
            message: "Registration successful",
            name: student.full_name,
            section: student.section,
            subjectsEnrolled: enrollment.rowCount
        });

    } catch (error) {
        if (client) {
            await client.query("ROLLBACK").catch(() => {});
        }

        if (error.code === "23505") {
            return res.status(409).json({
                message: "Account already exists"
            });
        }

        console.error("Registration error:", error.message);

        return res.status(500).json({
            message: "Registration failed"
        });

    } finally {
        if (client) client.release();
    }
});

// Login rate limiter
const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    skipSuccessfulRequests: true,
    message: {
        message: "Too many attempts. Try again later."
    }
});

// Student login
router.post("/login", loginLimiter, async (req, res) => {
    try {
        const { rollNumber, password } = req.body || {};

        if (
            typeof rollNumber !== "string" ||
            !/^\d{9}$/.test(rollNumber) ||
            typeof password !== "string" ||
            Buffer.byteLength(password, "utf8") > 72
        ) {
            return res.status(400).json({
                message: "Invalid login details"
            });
        }

        const result = await pool.query(
            `SELECT student_id, full_name, roll_number,
                    section, password_hash
             FROM students
             WHERE roll_number = $1`,
            [rollNumber]
        );

        const student = result.rows[0];

        if (!student) {
            return res.status(401).json({
                message: "Invalid roll number or password"
            });
        }

        const validPassword = await bcrypt.compare(
            password,
            student.password_hash
        );

        if (!validPassword) {
            return res.status(401).json({
                message: "Invalid roll number or password"
            });
        }

        const token = jwt.sign(
            {
                studentId: student.student_id, sessionTag: require("../utils/sessionTag")(student.password_hash)
            },
            process.env.JWT_SECRET,
            {
                algorithm: "HS256",
                expiresIn: "1h"
            }
        );

        return res.json({
            message: "Login successful",
            token,
            student: {
                name: student.full_name,
                rollNumber: student.roll_number,
                section: student.section
            }
        });

    } catch (error) {
        console.error("Login error:", error.message);

        return res.status(500).json({
            message: "Login failed"
        });
    }
});

router.get("/profile", authenticateToken, async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT
                s.student_id,
                s.roll_number,
                s.full_name,
                s.email,
                s.section,
                b.programme,
                b.admission_year,
                b.graduation_year
             FROM students s
             JOIN batches b
                ON s.batch_id = b.batch_id
             WHERE s.student_id = $1`,

            [req.studentId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                message: "Student not found"
            });
        }

        res.json(result.rows[0]);

    } catch (error) {
        console.error("Profile error:", error.message);

        res.status(500).json({
            message: "Unable to fetch profile"
        });
    }
});
module.exports = router;
