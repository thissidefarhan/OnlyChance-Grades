function calculateGPA(subjects) {

    let totalCredits = 0;
    let weightedPoints = 0;
    let predictedSubjects = 0;

    const excludedSubjects = [];
    const includedSubjects = [];

    for (const subject of subjects) {

        const credits = Number(subject.credits);
        const points = subject.predictedGradePoint;

        if (
            !Number.isInteger(points) ||
            points < 5 ||
            points > 10 ||
            !Number.isFinite(credits) ||
            credits <= 0
        ) {
            excludedSubjects.push(subject.courseCode);
            continue;
        }

        weightedPoints += credits * points;
        totalCredits += credits;
        predictedSubjects++;

        includedSubjects.push(subject.courseCode);
    }

    const estimatedGPA = totalCredits > 0
        ? Number((weightedPoints / totalCredits).toFixed(2))
        : null;

    return {
        estimatedGPA,
        totalSubjects: subjects.length,
        predictedSubjects,
        totalCredits,
        weightedPoints,
        includedSubjects,
        excludedSubjects,

        completePrediction:
            subjects.length > 0 &&
            predictedSubjects === subjects.length,

        message: predictedSubjects === 0
            ? "Insufficient data for GPA calculation"
            : predictedSubjects < subjects.length
            ? "Partial GPA based on available predictions"
            : "Estimated GPA based on CT performance"
    };
}

module.exports = calculateGPA;