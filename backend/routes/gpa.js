const express = require("express");
const pool = require("../db");

const authenticateToken =
    require("../middleware/authMiddleware");

const predictGrade =
    require("../utils/gradePredictor");

const calculateGPA =
    require("../utils/sgpaCalculator");

const router = express.Router();

router.get("/", authenticateToken, async (req, res) => {
    try {
        const result = await pool.query(
            `WITH scores AS (

                SELECT
                    e.student_id,
                    e.group_id,
                    a.assessment_name AS exam,
                    m.obtained_marks AS score

                FROM enrollments e

                JOIN marks m
                    ON e.enrollment_id = m.enrollment_id

                JOIN assessments a
                    ON m.assessment_id = a.assessment_id

                WHERE a.assessment_name IN ('CT1', 'CT2')

                UNION ALL

                SELECT
                    e.student_id,
                    e.group_id,
                    'Combined' AS exam,
                    SUM(m.obtained_marks) AS score

                FROM enrollments e

                JOIN marks m
                    ON e.enrollment_id = m.enrollment_id

                JOIN assessments a
                    ON m.assessment_id = a.assessment_id

                WHERE a.assessment_name IN ('CT1', 'CT2')

                GROUP BY e.student_id, e.group_id

                HAVING COUNT(DISTINCT a.assessment_name) = 2
            ),

            ranked_scores AS (

                SELECT
                    student_id,
                    group_id,
                    exam,
                    score,

                    COUNT(*) OVER (
                        PARTITION BY group_id, exam
                    ) AS participants,

                    AVG(score) OVER (
                        PARTITION BY group_id, exam
                    ) AS average_marks,

                    STDDEV_POP(score) OVER (
                        PARTITION BY group_id, exam
                    ) AS std_dev,

                    RANK() OVER (
                        PARTITION BY group_id, exam
                        ORDER BY score DESC
                    ) AS student_rank,

                    COUNT(*) OVER (
                        PARTITION BY group_id, exam, score
                    ) AS tied_students

                FROM scores
            )

            SELECT
                c.course_code,
                co.credits,
                exams.exam,
                rs.score,
                rs.participants,
                rs.average_marks,
                rs.std_dev,
                rs.student_rank,
                rs.tied_students,

                (
                    SELECT COUNT(*)
                    FROM student_roster sr

                    WHERE sr.batch_id = co.batch_id

                    AND (
                        gg.group_name = 'AB'
                        OR sr.section = gg.group_name
                    )
                ) AS total_students

            FROM enrollments e

            JOIN grading_groups gg
                ON e.group_id = gg.group_id

            JOIN course_offerings co
                ON gg.offering_id = co.offering_id

            JOIN courses c
                ON co.course_id = c.course_id

            CROSS JOIN (
                VALUES ('CT1'), ('CT2'), ('Combined')
            ) AS exams(exam)

            LEFT JOIN ranked_scores rs
                ON rs.student_id = e.student_id
                AND rs.group_id = e.group_id
                AND rs.exam = exams.exam

            WHERE e.student_id = $1
            AND co.semester = 1
            AND c.course_type = 'theory'

            ORDER BY c.course_code, exams.exam`,

            [req.studentId]
        );

        const data = {
            CT1: [],
            CT2: [],
            Combined: []
        };

        for (const row of result.rows) {

            const score = row.score === null
                ? null
                : Number(row.score);

            const average = Number(row.average_marks);
            const stdDev = Number(row.std_dev);

            const zScore =
                score !== null && stdDev > 0
                    ? (score - average) / stdDev
                    : null;

            const prediction = score !== null
                ? predictGrade({
                    zScore,
                    rank: Number(row.student_rank),
                    participants: Number(row.participants),
                    totalStudents: Number(row.total_students),
                    tiedStudents: Number(row.tied_students)
                })
                : {
                    grade: null,
                    gradePoint: null
                };

            data[row.exam].push({
                courseCode: row.course_code,
                credits: Number(row.credits),
                predictedGrade: prediction.grade,
                predictedGradePoint: prediction.gradePoint
            });
        }

        res.json({
            ct1: calculateGPA(data.CT1),
            ct2: calculateGPA(data.CT2),
            combined: calculateGPA(data.Combined)
        });

    } catch (error) {
        console.error("GPA error:", error.message);

        res.status(500).json({
            message: "Unable to calculate GPA"
        });
    }
});

module.exports = router;