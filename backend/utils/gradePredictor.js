const CONFIG = {
    minimumParticipants: 10,
    minimumCoverage: 20,
    sGradePercentage: 0.10,

    thresholds: {
        S: 1.5,
        A: 1.0,
        B: 0.5,
        C: -0.5,
        D: -1.0
    }
};

const gradePoints = {
    S: 10,
    A: 9,
    B: 8,
    C: 7,
    D: 6,
    E: 5
};

function getCoverageLevel(coverage) {
    if (coverage >= 90) return "Very High";
    if (coverage >= 70) return "High";
    if (coverage >= 40) return "Moderate";
    if (coverage >= 20) return "Preliminary";

    return "Insufficient";
}

function predictGrade({
    zScore,
    rank,
    participants,
    totalStudents,
    tiedStudents
}) {

    if (
        !Number.isInteger(participants) ||
        !Number.isInteger(totalStudents) ||
        totalStudents <= 0 ||
        participants < 0 ||
        participants > totalStudents
    ) {
        return {
            grade: null,
            gradePoint: null,
            reason: "Invalid participation data"
        };
    }

    const coverage = (participants / totalStudents) * 100;

    const coverageLevel = getCoverageLevel(coverage);

    // Check minimum participation
    if (
        participants < CONFIG.minimumParticipants ||
        coverage < CONFIG.minimumCoverage
    ) {
        return {
            grade: null,
            gradePoint: null,
            coverageLevel,
            reason: "Insufficient participation"
        };
    }

    // Check whether prediction is possible
    if (
        !Number.isFinite(zScore) ||
        !Number.isInteger(rank) ||
        rank < 1 ||
        rank > participants ||
        !Number.isInteger(tiedStudents) ||
        tiedStudents < 1 ||
        rank + tiedStudents - 1 > participants
    ) {
        return {
            grade: null,
            gradePoint: null,
            coverageLevel,
            reason: "Insufficient or invalid score data"
        };
    }

    const sGradeLimit = Math.floor(
        participants * CONFIG.sGradePercentage
    );

    const lastTiedRank = rank + tiedStudents - 1;

    let grade;

    if (
        zScore >= CONFIG.thresholds.S &&
        rank <= sGradeLimit
    ) {
        if (lastTiedRank > sGradeLimit) {
            return {
                grade: "S/A",
                gradePoint: null,
                gradePointRange: [9, 10],
                coverageLevel,
                reason: "Tie at S-grade boundary"
            };
        }

        grade = "S";

    } else if (zScore >= CONFIG.thresholds.A) {
        grade = "A";

    } else if (zScore >= CONFIG.thresholds.B) {
        grade = "B";

    } else if (zScore >= CONFIG.thresholds.C) {
        grade = "C";

    } else if (zScore >= CONFIG.thresholds.D) {
        grade = "D";

    } else {
        grade = "E";
    }

    return {
        grade,
        gradePoint: gradePoints[grade],
        coverageLevel,
        reason: "CT-based unofficial prediction"
    };
}

module.exports = predictGrade;