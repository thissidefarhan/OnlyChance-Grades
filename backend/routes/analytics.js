const express = require("express");
const predictGrade = require("../utils/gradePredictor");
const pool = require("../db");
const authenticateToken = require("../middleware/authMiddleware");

const router = express.Router();

router.get("/stats", authenticateToken, async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT
                c.course_code,
                c.course_name,
                gg.group_name,
                a.assessment_name,
                a.max_marks,
                my.obtained_marks AS your_marks,

                stats.participants,
                stats.class_average,
                stats.standard_deviation,
                stats.higher_scores,
                stats.lower_scores,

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

             JOIN (SELECT * FROM courses WHERE course_type = 'theory') c
                ON co.course_id = c.course_id

             JOIN (SELECT * FROM assessments WHERE assessment_name IN ('CT1', 'CT2')) a
                ON gg.group_id = a.group_id

             LEFT JOIN marks my
                ON my.enrollment_id = e.enrollment_id
                AND my.assessment_id = a.assessment_id

             CROSS JOIN LATERAL (
                SELECT
                    COUNT(*) AS participants,

                    AVG(m.obtained_marks)
                        AS class_average,

                    STDDEV_POP(m.obtained_marks)
                        AS standard_deviation,

                    COUNT(*) FILTER (
                        WHERE m.obtained_marks >
                        my.obtained_marks
                    ) AS higher_scores,

                    COUNT(*) FILTER (
                        WHERE m.obtained_marks <
                        my.obtained_marks
                    ) AS lower_scores

                FROM marks m
                WHERE m.assessment_id = a.assessment_id
                AND m.group_id = gg.group_id
             ) stats

             WHERE e.student_id = $1
             AND co.semester = 1

             ORDER BY c.course_code, a.assessment_name /* oc-theory-ct-only */`,

            [req.studentId]
        );

        const analytics = result.rows.map(row => {

            const participants = Number(row.participants);
            const totalStudents = Number(row.total_students);

            const marks = row.your_marks === null
                ? null
                : Number(row.your_marks);

            const average = Number(row.class_average);

            const sufficientData = participants >= 5;

            return {
                courseCode: row.course_code,
                courseName: row.course_name,
                group: row.group_name,
                assessment: row.assessment_name,

                yourMarks: marks,
                maxMarks: Number(row.max_marks),

                participants,
                totalStudents,

                coverage: totalStudents > 0
                    ? Number(
                        ((participants / totalStudents) * 100)
                        .toFixed(2)
                    )
                    : null,

                classAverage: sufficientData
                    ? Number(average.toFixed(2))
                    : null,

                standardDeviation: sufficientData
                    ? Number(
                        Number(row.standard_deviation)
                        .toFixed(2)
                    )
                    : null,

                rank: sufficientData && marks !== null
                    ? Number(row.higher_scores) + 1
                    : null,

                percentile: sufficientData && marks !== null
                    ? Number(
                        ((Number(row.lower_scores)
                        / participants) * 100).toFixed(2)
                    )
                    : null,

                differenceFromAverage:
                    sufficientData && marks !== null
                    ? Number((marks - average).toFixed(2))
                    : null,

                sufficientData
            };
        });

        res.json(analytics);

    } catch (error) {
        console.error("Analytics error:", error.message);

        res.status(500).json({
            message: "Unable to calculate statistics"
        });
    }
});
router.get("/combined", authenticateToken, async (req, res) => {
    try {
        const result = await pool.query(
            `WITH combined_scores AS (
                SELECT
                    e.student_id,
                    e.group_id,
                    SUM(m.obtained_marks) AS total_marks

                FROM enrollments e

                JOIN marks m
                    ON e.enrollment_id = m.enrollment_id

                JOIN assessments a
                    ON m.assessment_id = a.assessment_id

                WHERE a.assessment_name IN ('CT1', 'CT2')

                GROUP BY e.student_id, e.group_id

                HAVING COUNT(DISTINCT a.assessment_name) = 2
            ),

            group_stats AS (
                SELECT
                    group_id,
                    COUNT(*) AS participants,
                    AVG(total_marks) AS average_marks,
                    STDDEV_POP(total_marks) AS std_dev

                FROM combined_scores

                GROUP BY group_id
            )

            SELECT
                c.course_code,
                c.course_name,
                co.credits,
                gg.group_name,
                cs.total_marks AS your_marks,

                (
                    SELECT SUM(a.max_marks)
                    FROM assessments a
                    WHERE a.group_id = gg.group_id
                    AND a.assessment_name IN ('CT1', 'CT2')
                ) AS max_marks,

                COALESCE(gs.participants, 0) AS participants,
                gs.average_marks,
                gs.std_dev,

                (
                    SELECT COUNT(*)
                    FROM student_roster sr
                    WHERE sr.batch_id = co.batch_id
                    AND (
                        gg.group_name = 'AB'
                        OR sr.section = gg.group_name
                    )
                ) AS total_students,

                (
                    SELECT COUNT(*)
                    FROM combined_scores other
                    WHERE other.group_id = gg.group_id
                    AND other.total_marks > cs.total_marks
                ) AS higher_scores,

                (
                    SELECT COUNT(*)
                    FROM combined_scores other
                    WHERE other.group_id = gg.group_id
                    AND other.total_marks < cs.total_marks
                ) AS lower_scores

            FROM enrollments e

            JOIN grading_groups gg
                ON e.group_id = gg.group_id

            JOIN course_offerings co
                ON gg.offering_id = co.offering_id

            JOIN courses c
                ON co.course_id = c.course_id

            LEFT JOIN combined_scores cs
                ON cs.student_id = e.student_id
                AND cs.group_id = e.group_id

            LEFT JOIN group_stats gs
                ON gs.group_id = gg.group_id

            WHERE e.student_id = $1
            AND co.semester = 1
            AND c.course_type = 'theory'

            ORDER BY c.course_code`,

            [req.studentId]
        );

        const analytics = result.rows.map(row => {

            const participants = Number(row.participants);
            const totalStudents = Number(row.total_students);
            const maxMarks = Number(row.max_marks);

            const marks = row.your_marks === null
                ? null
                : Number(row.your_marks);

            const average = Number(row.average_marks);
            const stdDev = Number(row.std_dev);

            const sufficientData = participants >= 5;
            const eligible = sufficientData && marks !== null;

            const zScore = eligible && stdDev > 0
    ? (marks - average) / stdDev
    : null;

const rank = eligible
    ? Number(row.higher_scores) + 1
    : null;

const tiedStudents = eligible
    ? participants
        - Number(row.higher_scores)
        - Number(row.lower_scores)
    : null;

const prediction = marks !== null
    ? predictGrade({
        zScore,
        rank,
        participants,
        totalStudents,
        tiedStudents
    })
    : {
        grade: null,
        gradePoint: null,
        coverageLevel: null,
        reason: "Submit both CT1 and CT2 marks"
    };

            return {
                courseCode: row.course_code,
                courseName: row.course_name,
                credits: row.credits,
                group: row.group_name,

                yourMarks: marks,
                maxMarks,

                percentage: marks !== null && maxMarks > 0
                    ? Number(((marks / maxMarks) * 100).toFixed(2))
                    : null,

                participants,
                totalStudents,

                coverage: totalStudents > 0
                    ? Number(
                        ((participants / totalStudents) * 100)
                        .toFixed(2)
                    )
                    : null,

                classAverage: sufficientData
                    ? Number(average.toFixed(2))
                    : null,

                standardDeviation: sufficientData
                    ? Number(stdDev.toFixed(2))
                    : null,

                rank: eligible
                    ? Number(row.higher_scores) + 1
                    : null,

                percentile: eligible
                    ? Number(
                        ((Number(row.lower_scores)
                        / participants) * 100).toFixed(2)
                    )
                    : null,

                zScore: zScore !== null
    ? Number(zScore.toFixed(3))
    : null,

predictedGrade: prediction.grade,

predictedGradePoint: prediction.gradePoint,

gradePointRange: prediction.gradePointRange ?? null,

coverageLevel: prediction.coverageLevel,

predictionReason: prediction.reason,

sufficientData
            };
        });

        res.json(analytics);

    } catch (error) {
        console.error("Combined analytics error:", error.message);

        res.status(500).json({
            message: "Unable to calculate combined analytics"
        });
    }
});
module.exports = router;