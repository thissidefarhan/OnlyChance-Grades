CREATE TABLE student_roster (
    roll_number VARCHAR(20) PRIMARY KEY,
    full_name VARCHAR(100) NOT NULL,
    batch_id INT NOT NULL
        REFERENCES batches(batch_id),
    section VARCHAR(10) NOT NULL
);

CREATE TABLE email_verifications (
    verification_id SERIAL PRIMARY KEY,

    roll_number VARCHAR(20) UNIQUE NOT NULL
        REFERENCES student_roster(roll_number),

    otp_hash TEXT NOT NULL,

    expires_at TIMESTAMPTZ NOT NULL,

    attempts INT NOT NULL DEFAULT 0
        CHECK (attempts >= 0),

    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);