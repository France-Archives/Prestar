// Server/validators/authValidator.js
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const wmsuEmailPattern = /^[^\s@]+@wmsu\.edu\.ph$/i;
const namePattern = /^\p{L}[\p{L}\s'.-]*$/u;
const studentNumberPattern = /^[A-Za-z0-9-]+$/;
const studentTypes = new Set(["Regular", "Transferee", "Returnee", "Other"]);

/** Password rules shared by signup and password reset. Returns the error message, or null when valid. */
export function passwordPolicyError(password) {
  if (typeof password !== "string" || password.length < 8) {
    return "Password must be at least 8 characters long.";
  }
  if (Buffer.byteLength(password, "utf8") > 72) {
    return "Password must not exceed 72 bytes.";
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return "Password must contain at least one letter and one number.";
  }
  return null;
}

function validName(value) {
  return typeof value === "string"
    && value.trim().length > 0
    && value.trim().length <= 100
    && namePattern.test(value.trim());
}

export function validateLogin(req, res, next) {
  const { email, password } = req.body ?? {};
  const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";

  if (!emailPattern.test(normalizedEmail)) {
    return res.status(400).json({ error: "A valid email address is required." });
  }
  if (typeof password !== "string" || password.length === 0) {
    return res.status(400).json({ error: "Password is required." });
  }

  req.body.email = normalizedEmail;
  return next();
}

export function validateSignup(req, res, next) {
  const body = req.body;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return res.status(400).json({ error: "A JSON request body is required." });
  }

  // Student number: frontend sends studentNumber; legacy sends student_number or student_id
  const studentNumber = body.student_number || body.studentNumber || body.student_id;
  if (typeof studentNumber !== "string" || !studentNumber.trim()) {
    return res.status(400).json({ error: "student_number is required." });
  }
  if (studentNumber.trim().length > 50) {
    return res.status(400).json({ error: "student_number is too long." });
  }
  body.student_number = studentNumber.trim();
  body.studentNumber = body.student_number;
  if (!studentNumberPattern.test(body.student_number)) {
    return res.status(400).json({ error: "Student number may contain letters, numbers, and dashes only." });
  }

  // First name: frontend sends firstName, legacy sends first_name
  const firstName = body.first_name || body.firstName;
  if (typeof firstName !== "string" || !firstName.trim()) {
    return res.status(400).json({ error: "first_name is required." });
  }
  if (firstName.trim().length > 100) {
    return res.status(400).json({ error: "first_name is too long." });
  }
  body.first_name = firstName.trim();
  body.firstName = body.first_name;
  if (!validName(body.first_name)) {
    return res.status(400).json({ error: "First name may contain letters, spaces, apostrophes, periods, and dashes only." });
  }

  // Last name: frontend sends lastName, legacy sends last_name
  const lastName = body.last_name || body.lastName;
  if (typeof lastName !== "string" || !lastName.trim()) {
    return res.status(400).json({ error: "last_name is required." });
  }
  if (lastName.trim().length > 100) {
    return res.status(400).json({ error: "last_name is too long." });
  }
  body.last_name = lastName.trim();
  body.lastName = body.last_name;
  if (!validName(body.last_name)) {
    return res.status(400).json({ error: "Last name may contain letters, spaces, apostrophes, periods, and dashes only." });
  }

  // Middle name and suffix (optional in frontend)
  const middleName = body.middle_name ?? body.middleName;
  if (middleName !== undefined && middleName !== null && middleName !== "") {
    if (!validName(middleName)) {
      return res.status(400).json({ error: "Middle name may contain letters, spaces, apostrophes, periods, and dashes only." });
    }
    body.middle_name = middleName.trim();
    body.middleName = body.middle_name;
  }
  if (body.suffix !== undefined && body.suffix !== null && body.suffix !== "") {
    if (!validName(body.suffix)) {
      return res.status(400).json({ error: "Suffix may contain letters, spaces, apostrophes, periods, and dashes only." });
    }
    body.suffix = body.suffix.trim();
  }

  // Email
  if (typeof body.email !== "string" || !body.email.trim()) {
    return res.status(400).json({ error: "email is required." });
  }
  body.email = body.email.trim().toLowerCase();
  if (body.email.length > 255) {
    return res.status(400).json({ error: "email is too long." });
  }
  if (!emailPattern.test(body.email)) {
    return res.status(400).json({ error: "A valid email address is required." });
  }
  if (!wmsuEmailPattern.test(body.email)) {
    return res.status(400).json({ error: "Email must be a valid WMSU email address ending with @wmsu.edu.ph." });
  }
  if (body.email.length > 255) {
    return res.status(400).json({ error: "Email must be 255 characters or fewer." });
  }

  const passwordError = passwordPolicyError(body.password);
  if (passwordError) {
    return res.status(400).json({ error: passwordError });
  }

  if (body.termsAccepted !== true || body.privacyPolicyAccepted !== true) {
    return res.status(400).json({ error: "You must accept the Terms and Privacy Policy." });
  }

  const studentType = body.student_type || body.studentType;
  if (studentType !== undefined) {
    if (!studentTypes.has(studentType)) {
      return res.status(400).json({ error: "student_type must be Regular, Transferee, Returnee, or Other." });
    }
    body.student_type = studentType;
    body.studentType = studentType;
  }

  // Course / Program mapping: in DB it is course, in frontend it is program
  const course = body.course || body.program || body.submitted_course;
  if (typeof course !== "string" || !course.trim()) {
    return res.status(400).json({ error: "Course is required." });
  }
  if (course.trim().length > 150) {
    return res.status(400).json({ error: "Course must be 150 characters or fewer." });
  }
  body.course = course.trim();
  body.program = body.course;

  // Year level: frontend sends yearLevel (1-10), backend uses year_level
  const yearLevel = body.year_level !== undefined && body.year_level !== null && body.year_level !== ""
    ? body.year_level
    : (body.yearLevel !== undefined && body.yearLevel !== null && body.yearLevel !== ""
      ? body.yearLevel
      : body.submitted_year_level);

  const year = Number(yearLevel);
  if (yearLevel === undefined || yearLevel === null || yearLevel === "" || !Number.isInteger(year) || year < 1 || year > 10) {
    return res.status(400).json({ error: "Year level must be an integer from 1 to 10." });
  }
  body.year_level = year;
  body.yearLevel = year;

  if (typeof body.college !== "string" || !body.college.trim()) {
    return res.status(400).json({ error: "College is required." });
  }
  if (body.college.trim().length > 150) {
    return res.status(400).json({ error: "College must be 150 characters or fewer." });
  }
  body.college = body.college.trim();

  return next();
}

// PATCH /auth/me: body key -> users/students column. Anything else is refused.
const PROFILE_FIELDS = {
  firstName: "first_name", first_name: "first_name",
  lastName: "last_name", last_name: "last_name",
  middleName: "middle_name", middle_name: "middle_name",
  suffix: "suffix",
  college: "college",
  program: "course", course: "course",
  yearLevel: "year_level", year_level: "year_level",
};
const PROFILE_LABELS = {
  first_name: "First name", last_name: "Last name", middle_name: "Middle name", suffix: "Suffix",
  college: "College", course: "Course", year_level: "Year level",
};

/** Validates PATCH /auth/me and puts the normalised changes, keyed by column, on req.profile. */
export function validateProfileUpdate(req, res, next) {
  const body = req.body;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return res.status(400).json({ error: "A JSON request body is required." });
  }

  const profile = {};
  for (const [key, value] of Object.entries(body)) {
    const column = PROFILE_FIELDS[key];
    if (!column) return res.status(400).json({ error: `"${key}" cannot be changed here.` });
    const label = PROFILE_LABELS[column];

    if (column === "middle_name" || column === "suffix") {
      if (value === null || value === "") {
        profile[column] = null;
        continue;
      }
      if (!validName(value)) {
        return res.status(400).json({ error: `${label} may contain letters, spaces, apostrophes, periods, and dashes only (up to 100 characters).` });
      }
      profile[column] = value.trim();
    } else if (column === "first_name" || column === "last_name") {
      if (!validName(value)) {
        return res.status(400).json({ error: `${label} is required and may contain letters, spaces, apostrophes, periods, and dashes only (up to 100 characters).` });
      }
      profile[column] = value.trim();
    } else if (column === "college" || column === "course") {
      if (typeof value !== "string" || !value.trim() || value.trim().length > 150) {
        return res.status(400).json({ error: `${label} is required and must be 150 characters or fewer.` });
      }
      profile[column] = value.trim();
    } else {
      const year = Number(value);
      if (value === null || value === "" || typeof value === "boolean" || !Number.isInteger(year) || year < 1 || year > 10) {
        return res.status(400).json({ error: "Year level must be an integer from 1 to 10." });
      }
      profile[column] = year;
    }
  }

  req.profile = profile;
  return next();
}

export function validateVerifyOtp(req, res, next) {
  const { email, otp } = req.body ?? {};
  const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";

  if (!emailPattern.test(normalizedEmail)) {
    return res.status(400).json({ error: "A valid email address is required." });
  }
  if (!wmsuEmailPattern.test(normalizedEmail)) {
    return res.status(400).json({ error: "Email must be a valid WMSU email address ending with @wmsu.edu.ph." });
  }

  if (typeof otp !== "string" || !/^\d{6}$/.test(otp.trim())) {
    return res.status(400).json({ error: "A 6-digit OTP is required." });
  }

  req.body.email = normalizedEmail;
  req.body.otp = otp.trim();
  return next();
}

export function validateResendOtp(req, res, next) {
  const { email } = req.body ?? {};
  const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";

  if (!emailPattern.test(normalizedEmail)) {
    return res.status(400).json({ error: "A valid email address is required." });
  }
  if (!wmsuEmailPattern.test(normalizedEmail)) {
    return res.status(400).json({ error: "Email must be a valid WMSU email address ending with @wmsu.edu.ph." });
  }

  req.body.email = normalizedEmail;
  return next();
}