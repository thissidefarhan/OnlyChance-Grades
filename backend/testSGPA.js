const calculateGPA = require("./utils/sgpaCalculator");

const subjects = [
    {
        courseCode: "CA711",
        credits: 3,
        predictedGradePoint: 9
    },
    {
        courseCode: "CA713",
        credits: 3,
        predictedGradePoint: 8
    },
    {
        courseCode: "CA715",
        credits: 3,
        predictedGradePoint: 9
    },
    {
        courseCode: "CA717",
        credits: 3,
        predictedGradePoint: 10
    },
    {
        courseCode: "CA719",
        credits: 4,
        predictedGradePoint: 8
    }
];

const result = calculateGPA(subjects);

console.log(result);