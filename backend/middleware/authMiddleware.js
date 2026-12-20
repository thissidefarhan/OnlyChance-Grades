const jwt = require("jsonwebtoken");

const authenticateToken = async (req, res, next) => {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return res.status(401).json({
            message: "Access denied. Token required."
        });
    }

    const token = authHeader.slice(7);

    try {
        const decoded = jwt.verify(
            token,
            process.env.JWT_SECRET,
            { algorithms: ["HS256"] }
        );

        if (!Number.isInteger(decoded.studentId)) {
            return res.status(401).json({
                message: "Invalid token"
            });
        }

        const {rows} = await require("../db").query(
            "SELECT password_hash FROM students WHERE student_id = $1",
            [decoded.studentId]
        );
        if (!rows.length || decoded.sessionTag !== require("../utils/sessionTag")(rows[0].password_hash)) {
            return res.status(401).json({message:"Session ended. Log in again."});
        }
        req.studentId = decoded.studentId;


        next();

    } catch (error) {
        return res.status(401).json({
            message: "Invalid or expired token"
        });
    }
};

module.exports = authenticateToken;