const express = require("express");
const pool = require("../db");
const authenticateToken = require("../middleware/authMiddleware");

const router = express.Router();

router.get("/subjects", authenticateToken, async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT
                e.enrollment_id,
                c.course_code,
                c.course_name,
                co.credits,
                gg.group_name,
                a.assessment_id,
                a.assessment_name,
                a.max_marks,
                m.obtained_marks

             FROM enrollments e

             JOIN grading_groups gg
                ON e.group_id = gg.group_id

             JOIN course_offerings co
                ON gg.offering_id = co.offering_id

             JOIN courses c
                ON co.course_id = c.course_id

             JOIN assessments a
                ON gg.group_id = a.group_id

             LEFT JOIN marks m
                ON e.enrollment_id = m.enrollment_id
                AND a.assessment_id = m.assessment_id

             WHERE e.student_id = $1
             AND co.semester = 1

             ORDER BY c.course_code, a.assessment_name`,

            [req.studentId]
        );

        res.json(result.rows);

    } catch (error) {
        console.error("Subjects error:", error.message);

        res.status(500).json({
            message: "Unable to fetch subjects"
        });
    }
});

router.post("/submit", authenticateToken, async (req, res) => {
    try {
        const { assessmentId, obtainedMarks } = req.body || {};

        // Validate input
        if (
            !Number.isInteger(assessmentId) ||
            assessmentId <= 0 ||
            typeof obtainedMarks !== "number" ||
            !Number.isFinite(obtainedMarks) ||
            obtainedMarks < 0 ||
            !/^\d+(\.\d{1,2})?$/.test(String(obtainedMarks))
        ) {
            return res.status(400).json({
                message: "Invalid assessment or marks"
            });
        }

        // Find the student's enrollment
        const assessment = await pool.query(
            `SELECT
                e.enrollment_id,
                e.group_id,
                a.max_marks
             FROM enrollments e
             JOIN assessments a
                ON e.group_id = a.group_id
             WHERE e.student_id = $1
             AND a.assessment_id = $2`,

            [req.studentId, assessmentId]
        );

        if (assessment.rows.length === 0) {
            return res.status(403).json({
                message: "Assessment not available to you"
            });
        }

        const {
            enrollment_id,
            group_id,
            max_marks
        } = assessment.rows[0];

        // Check maximum marks
        if (obtainedMarks > Number(max_marks)) {
            return res.status(400).json({
                message: `Marks cannot exceed ${max_marks}`
            });
        }

        // Insert or update marks
        const result = await pool.query(
            `INSERT INTO marks
             (enrollment_id, assessment_id,
              group_id, obtained_marks)

             VALUES ($1, $2, $3, $4)

             ON CONFLICT (enrollment_id, assessment_id)
             DO UPDATE SET
                obtained_marks = EXCLUDED.obtained_marks,
                updated_at = CURRENT_TIMESTAMP

             RETURNING assessment_id, obtained_marks`,

            [
                enrollment_id,
                assessmentId,
                group_id,
                obtainedMarks
            ]
        );

        res.json({
            message: "Marks saved successfully",
            data: result.rows[0]
        });

    } catch (error) {
        console.error("Marks submission error:", error.message);

        res.status(500).json({
            message: "Unable to save marks"
        });
    }
});     
router.delete("/:assessmentId", authenticateToken, async (req, res) => {
    try {
        const assessmentId = Number(req.params.assessmentId);

        if (
            !Number.isInteger(assessmentId) ||
            assessmentId <= 0 ||
            assessmentId > 2147483647
        ) {
            return res.status(400).json({
                message: "Invalid assessment ID"
            });
        }

        const result = await pool.query(
            `DELETE FROM marks m
             USING enrollments e
             WHERE m.enrollment_id = e.enrollment_id
             AND e.student_id = $1
             AND m.assessment_id = $2
             RETURNING m.mark_id`,

            [req.studentId, assessmentId]
        );

        if (result.rowCount === 0) {
            return res.status(404).json({
                message: "No submitted marks found"
            });
        }

        res.json({
            message: "Marks deleted successfully"
        });

    } catch (error) {
        console.error("Delete marks error:", error.message);

        res.status(500).json({
            message: "Unable to delete marks"
        });
    }
});
module.exports = router;