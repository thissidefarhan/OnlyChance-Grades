const predictGrade = require("./utils/gradePredictor");

const students = [
    { zScore: 2.1, rank: 3 },
    { zScore: 1.7, rank: 12 },
    { zScore: 1.2, rank: 15 },
    { zScore: 0.7, rank: 25 },
    { zScore: 0.1, rank: 46 },
    { zScore: -0.8, rank: 78 },
    { zScore: -1.3, rank: 91 }
];

const results = students.map(student => {

    const prediction = predictGrade({
        zScore: student.zScore,
        rank: student.rank,
        participants: 100,
        totalStudents: 115,
        tiedStudents: 1
    });

    return {
        zScore: student.zScore,
        rank: student.rank,
        grade: prediction.grade,
        gradePoint: prediction.gradePoint
    };
});

console.table(results);