CREATE TABLE batches (
    batch_id SERIAL PRIMARY KEY,
    programme VARCHAR(50) NOT NULL,
    admission_year INT NOT NULL,
    graduation_year INT NOT NULL,

    UNIQUE (programme, admission_year),
    CHECK (graduation_year > admission_year)
);
CREATE TABLE students (
    student_id SERIAL PRIMARY KEY,
    roll_number VARCHAR(20) UNIQUE NOT NULL,
    full_name VARCHAR(100) NOT NULL,
    email VARCHAR(150) UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    batch_id INT NOT NULL REFERENCES batches(batch_id),
    section VARCHAR(10) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO batches
(programme, admission_year, graduation_year)
VALUES ('MCA', 2026, 2029);


CREATE TABLE courses (
    course_id SERIAL PRIMARY KEY,
    course_code VARCHAR(15) UNIQUE NOT NULL,
    course_name VARCHAR(150) NOT NULL,
    course_type VARCHAR(20) NOT NULL,

    CHECK (course_type IN (
        'theory', 'lab', 'project', 'internship'
    ))
);
INSERT INTO courses
(course_code, course_name, course_type)
VALUES
('CA711', 'Problem Solving and Programming', 'theory'),
('CA713', 'Mathematical Foundations of Computer Applications', 'theory'),
('CA715', 'Digital Logic and Computer Organization', 'theory'),
('CA717', 'Data Structures and Applications', 'theory'),
('CA719', 'Operating Systems', 'theory'),
('CA701', 'Problem Solving Lab using Python', 'lab'),
('CA703', 'Data Structures Lab using C', 'lab');
CREATE TABLE course_offerings (
    offering_id SERIAL PRIMARY KEY,
    course_id INT NOT NULL REFERENCES courses(course_id),
    batch_id INT NOT NULL REFERENCES batches(batch_id),
    semester INT NOT NULL,
    credits INT NOT NULL,

    CHECK (semester > 0),
    CHECK (credits > 0),

    UNIQUE (course_id, batch_id, semester)
);
INSERT INTO course_offerings
(course_id, batch_id, semester, credits)
SELECT
    course_id,
    1,
    1,
    CASE course_code
        WHEN 'CA719' THEN 4
        WHEN 'CA701' THEN 2
        WHEN 'CA703' THEN 2
        ELSE 3
    END
FROM courses;
CREATE TABLE grading_groups (
    group_id SERIAL PRIMARY KEY,
    offering_id INT NOT NULL
        REFERENCES course_offerings(offering_id),

    group_name VARCHAR(20) NOT NULL,

    UNIQUE (offering_id, group_name)
);
INSERT INTO grading_groups
(offering_id, group_name)
SELECT co.offering_id, groups.group_name
FROM course_offerings co
JOIN courses c ON co.course_id = c.course_id
CROSS JOIN (
    VALUES ('A'), ('B'), ('AB')
) AS groups(group_name)
WHERE co.batch_id = 1
AND co.semester = 1
AND (
    (
        c.course_code IN ('CA711', 'CA715')
        AND groups.group_name IN ('A', 'B')
    )
    OR
    (
        c.course_code IN ('CA713', 'CA717', 'CA719')
        AND groups.group_name = 'AB'
    )
);

CREATE TABLE enrollments (
    enrollment_id SERIAL PRIMARY KEY,
    student_id INT NOT NULL
        REFERENCES students(student_id),
    group_id INT NOT NULL
        REFERENCES grading_groups(group_id),

    UNIQUE (student_id, group_id),
    UNIQUE (enrollment_id, group_id)
);
CREATE TABLE assessments (
    assessment_id SERIAL PRIMARY KEY,
    group_id INT NOT NULL
        REFERENCES grading_groups(group_id),

    assessment_name VARCHAR(20) NOT NULL,
    max_marks NUMERIC(5,2) NOT NULL,

    CHECK (max_marks > 0),

    UNIQUE (group_id, assessment_name),
    UNIQUE (assessment_id, group_id)
);
INSERT INTO assessments
(group_id, assessment_name, max_marks)

SELECT
    gg.group_id,
    a.assessment_name,
    CASE
        WHEN c.course_code = 'CA711'
            AND gg.group_name = 'A'
        THEN 15
        ELSE 20
    END

FROM grading_groups gg
JOIN course_offerings co
    ON gg.offering_id = co.offering_id
JOIN courses c
    ON co.course_id = c.course_id

CROSS JOIN (
    VALUES ('CT1'), ('CT2')
) AS a(assessment_name)

WHERE c.course_type = 'theory'
AND co.batch_id = 1
AND co.semester = 1;
CREATE TABLE marks (
    mark_id SERIAL PRIMARY KEY,

    enrollment_id INT NOT NULL,
    assessment_id INT NOT NULL,
    group_id INT NOT NULL,

    obtained_marks NUMERIC(5,2) NOT NULL,

    submitted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CHECK (obtained_marks >= 0),

    UNIQUE (enrollment_id, assessment_id),

    FOREIGN KEY (enrollment_id, group_id)
        REFERENCES enrollments(enrollment_id, group_id),

    FOREIGN KEY (assessment_id, group_id)
        REFERENCES assessments(assessment_id, group_id)
);

CREATE TABLE results (
    result_id SERIAL PRIMARY KEY,

    enrollment_id INT UNIQUE NOT NULL
        REFERENCES enrollments(enrollment_id),

    grade VARCHAR(1) NOT NULL,

    grade_points INT GENERATED ALWAYS AS (
        CASE grade
            WHEN 'S' THEN 10
            WHEN 'A' THEN 9
            WHEN 'B' THEN 8
            WHEN 'C' THEN 7
            WHEN 'D' THEN 6
            WHEN 'E' THEN 5
            WHEN 'F' THEN 0
        END
    ) STORED,

    submitted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CHECK (grade IN (
        'S', 'A', 'B', 'C', 'D',
        'E', 'F', 'X', 'V'
    ))
);
CREATE OR REPLACE FUNCTION validate_marks()
RETURNS TRIGGER AS $$
DECLARE
    maximum_marks NUMERIC(5,2);
BEGIN
    SELECT max_marks
    INTO maximum_marks
    FROM assessments
    WHERE assessment_id = NEW.assessment_id;

    IF NEW.obtained_marks > maximum_marks THEN
        RAISE EXCEPTION
            'Obtained marks cannot exceed %',
            maximum_marks;
    END IF;

    NEW.updated_at = CURRENT_TIMESTAMP;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER check_marks
BEFORE INSERT OR UPDATE ON marks
FOR EACH ROW
EXECUTE FUNCTION validate_marks();
CREATE OR REPLACE FUNCTION validate_enrollment()
RETURNS TRIGGER AS $$
DECLARE
    student_batch INT;
    student_section VARCHAR(10);
    course_batch INT;
    selected_group VARCHAR(20);
BEGIN
    SELECT batch_id, section
    INTO student_batch, student_section
    FROM students
    WHERE student_id = NEW.student_id;

    SELECT co.batch_id, gg.group_name
    INTO course_batch, selected_group
    FROM grading_groups gg
    JOIN course_offerings co
        ON gg.offering_id = co.offering_id
    WHERE gg.group_id = NEW.group_id;

    IF student_batch <> course_batch THEN
        RAISE EXCEPTION 'Batch mismatch';
    END IF;

    IF selected_group <> 'AB'
       AND selected_group <> student_section THEN
        RAISE EXCEPTION 'Section mismatch';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER check_enrollment
BEFORE INSERT OR UPDATE ON enrollments
FOR EACH ROW
EXECUTE FUNCTION validate_enrollment();