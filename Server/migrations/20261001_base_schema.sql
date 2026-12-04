-- Migration: base schema for a FRESH database (tables, constraints, views, triggers, audit trigger).
-- Generated from the real Prestar database (pg_dump --schema-only, 2026-12-04, before the
-- 20261203+ migrations) so fresh/test databases enforce exactly the same rules as production.
-- Do NOT run this on an existing database; it is applied only by scripts/createTestDb.js and on new installs.
--
-- PostgreSQL database dump
--


-- Dumped from database version 18.6 (Ubuntu 18.6-0ubuntu0.26.04.1)
-- Dumped by pg_dump version 18.6 (Ubuntu 18.6-0ubuntu0.26.04.1)


--
-- Name: fn_check_no_active_penalty(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_check_no_active_penalty() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM public.v_user_active_penalties
        WHERE user_id = NEW.user_id
    ) THEN
        RAISE EXCEPTION 'Borrowing request denied: student has active unpaid penalties.';
    END IF;
    RETURN NEW;
END;
$$;


--
-- Name: fn_check_student_borrow_eligibility(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_check_student_borrow_eligibility() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM public.students s
        JOIN public.users u
          ON u.user_id = s.user_id
        JOIN public.student_verifications sv
          ON sv.user_id = s.user_id
        JOIN public.academic_terms at
          ON at.term_id = sv.term_id
        WHERE s.user_id = NEW.user_id
          AND u.role = 'Student'
          AND u.status = 'Active'
          AND sv.status = 'Approved'
          AND at.status = 'Active'
          AND (
              sv.valid_from IS NULL
              OR sv.valid_from <= CURRENT_DATE
          )
          AND (
              sv.valid_until IS NULL
              OR sv.valid_until >= CURRENT_DATE
          )
    ) THEN
        RAISE EXCEPTION
          'Borrowing request denied: student must be active and have an approved, valid enrollment verification for an active academic term.';
    END IF;

    RETURN NEW;
END;
$$;


--
-- Name: fn_check_verification_reviewer(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_check_verification_reviewer() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    v_reviewer_role VARCHAR(20);
BEGIN
    IF NEW.status IN ('Approved', 'Rejected') THEN
        SELECT role
        INTO v_reviewer_role
        FROM public.users
        WHERE user_id = NEW.reviewed_by
          AND status = 'Active';

        IF v_reviewer_role IS NULL
           OR v_reviewer_role NOT IN ('Librarian', 'Admin') THEN
            RAISE EXCEPTION
              'Only an active librarian or admin can review student verification.';
        END IF;

        IF NEW.reviewed_at IS NULL THEN
            RAISE EXCEPTION
              'A review timestamp is required for approved or rejected verification.';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;


--
-- Name: fn_prestar_audit_log(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_prestar_audit_log() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    v_old JSONB := NULL;
    v_new JSONB := NULL;
    v_record JSONB;
    v_actor_id BIGINT;
    v_entity_id TEXT;
    v_id_keys TEXT[] := ARRAY[
        'user_id',
        'verification_id',
        'request_id',
        'borrow_id',
        'return_id',
        'penalty_id',
        'payment_id',
        'copy_id',
        'book_id',
        'category_id',
        'author_id',
        'reservation_id',
        'renewal_id',
        'suspension_id',
        'term_id',
        'preference_id',
        'audit_id'
    ];
    v_key TEXT;
BEGIN
    -- Read the authenticated actor ID supplied by the
    -- database session, if one has been set.
    v_actor_id :=
        NULLIF(current_setting('app.user_id', TRUE), '')::BIGINT;

    IF TG_OP IN ('UPDATE', 'DELETE') THEN
        v_old := to_jsonb(OLD)
            - 'password_hash'
            - 'proof_file';
    END IF;

    IF TG_OP IN ('INSERT', 'UPDATE') THEN
        v_new := to_jsonb(NEW)
            - 'password_hash'
            - 'proof_file';
    END IF;

    -- Find the primary-record identifier from the row.
    v_record := COALESCE(v_new, v_old);

    FOREACH v_key IN ARRAY v_id_keys LOOP
        IF v_record ? v_key THEN
            v_entity_id := v_record ->> v_key;
            EXIT;
        END IF;
    END LOOP;

    INSERT INTO public.audit_logs (
        actor_user_id,
        action,
        entity_table,
        entity_id,
        old_values,
        new_values,
        created_at
    )
    VALUES (
        v_actor_id,
        TG_TABLE_NAME || '_' || TG_OP,
        TG_TABLE_NAME,
        v_entity_id,
        v_old,
        v_new,
        NOW()
    );

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;

    RETURN NEW;
END;
$$;


--
-- Name: generate_signup_reference_no(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.generate_signup_reference_no() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF NEW.reference_no IS NULL OR NEW.reference_no = '' THEN
        NEW.reference_no :=
            'PRE-' ||
            TO_CHAR(CURRENT_DATE, 'YYYYMMDD') ||
            '-' ||
            UPPER(SUBSTRING(
                MD5(RANDOM()::TEXT || CLOCK_TIMESTAMP()::TEXT)
                FROM 1 FOR 6
            ));
    END IF;

    RETURN NEW;
END;
$$;




--
-- Name: academic_terms; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.academic_terms (
    term_id bigint NOT NULL,
    term_name character varying(100) NOT NULL,
    start_date date NOT NULL,
    end_date date NOT NULL,
    cor_deadline date NOT NULL,
    status character varying(20) DEFAULT 'Upcoming'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT academic_terms_check CHECK ((end_date >= start_date)),
    CONSTRAINT academic_terms_check1 CHECK ((cor_deadline >= start_date)),
    CONSTRAINT academic_terms_status_check CHECK (((status)::text = ANY (ARRAY[('Upcoming'::character varying)::text, ('Active'::character varying)::text, ('Completed'::character varying)::text])))
);


--
-- Name: academic_terms_term_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.academic_terms ALTER COLUMN term_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.academic_terms_term_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: admins; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.admins (
    user_id bigint NOT NULL,
    employee_number character varying(50)
);


--
-- Name: audit_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.audit_logs (
    audit_id bigint NOT NULL,
    actor_user_id bigint,
    action character varying(100) NOT NULL,
    entity_table character varying(100),
    entity_id text,
    old_values jsonb,
    new_values jsonb,
    ip_address inet,
    user_agent text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: audit_logs_audit_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.audit_logs ALTER COLUMN audit_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.audit_logs_audit_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: authors; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.authors (
    author_id bigint NOT NULL,
    first_name character varying(100) NOT NULL,
    last_name character varying(100) NOT NULL,
    biography text,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: authors_author_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.authors ALTER COLUMN author_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.authors_author_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: book_copies; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.book_copies (
    copy_id bigint NOT NULL,
    book_id bigint NOT NULL,
    accession_no character varying(50) NOT NULL,
    condition_status character varying(20) DEFAULT 'Good'::character varying NOT NULL,
    status character varying(20) DEFAULT 'Available'::character varying NOT NULL,
    shelf_location character varying(100),
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT chk_copy_condition CHECK (((condition_status)::text = ANY (ARRAY[('Good'::character varying)::text, ('Damaged'::character varying)::text]))),
    CONSTRAINT chk_copy_status CHECK (((status)::text = ANY (ARRAY['Available'::text, 'Reserved'::text, 'Borrowed'::text, 'Maintenance'::text, 'Lost'::text])))
);


--
-- Name: book_copies_copy_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.book_copies ALTER COLUMN copy_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.book_copies_copy_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: books; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.books (
    book_id bigint NOT NULL,
    category_id bigint NOT NULL,
    author_id bigint NOT NULL,
    title character varying(255) NOT NULL,
    isbn character varying(20) NOT NULL,
    publisher character varying(255),
    year_published integer,
    price numeric(10,2),
    description text,
    cover_image text,
    status character varying(20) DEFAULT 'Active'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT chk_book_price CHECK (((price IS NULL) OR (price > (0)::numeric))),
    CONSTRAINT chk_book_status CHECK (((status)::text = ANY (ARRAY[('Active'::character varying)::text, ('Archived'::character varying)::text]))),
    CONSTRAINT chk_book_year CHECK (((year_published IS NULL) OR ((year_published >= 1000) AND (year_published <= 2100))))
);


--
-- Name: books_book_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.books ALTER COLUMN book_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.books_book_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: borrow_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.borrow_requests (
    request_id bigint NOT NULL,
    user_id bigint NOT NULL,
    book_id bigint NOT NULL,
    requested_days smallint NOT NULL,
    request_date timestamp with time zone DEFAULT now() NOT NULL,
    status character varying(20) DEFAULT 'Pending'::character varying NOT NULL,
    reviewed_by bigint,
    reviewed_at timestamp with time zone,
    pickup_deadline timestamp with time zone,
    remarks text,
    CONSTRAINT borrow_requests_requested_days_check CHECK (((requested_days >= 1) AND (requested_days <= 60))),
    CONSTRAINT borrow_requests_status_check CHECK (((status)::text = ANY (ARRAY['Pending'::text, 'Approved'::text, 'Rejected'::text, 'Cancelled'::text, 'Fulfilled'::text, 'Expired'::text])))
);


--
-- Name: borrow_requests_request_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.borrow_requests ALTER COLUMN request_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.borrow_requests_request_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: borrowed_books; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.borrowed_books (
    borrow_id bigint NOT NULL,
    request_id bigint NOT NULL,
    book_id bigint NOT NULL,
    copy_id bigint NOT NULL,
    borrow_date timestamp with time zone DEFAULT now() NOT NULL,
    due_date date,
    status character varying(20) DEFAULT 'Borrowed'::character varying NOT NULL,
    issued_by bigint,
    assigned_by bigint,
    assigned_at timestamp with time zone,
    picked_up_at timestamp with time zone,
    CONSTRAINT borrowed_books_status_check CHECK (((status)::text = ANY (ARRAY['Reserved'::text, 'Borrowed'::text, 'Returned'::text, 'Lost'::text, 'Cancelled'::text]))),
    CONSTRAINT chk_borrowed_books_due_date CHECK ((due_date >= (borrow_date)::date)),
    CONSTRAINT chk_borrowed_books_stage CHECK ((((status)::text = ANY (ARRAY['Reserved'::text, 'Cancelled'::text])) OR ((due_date IS NOT NULL) AND (issued_by IS NOT NULL))))
);


--
-- Name: borrowed_books_borrow_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.borrowed_books ALTER COLUMN borrow_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.borrowed_books_borrow_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: categories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.categories (
    category_id bigint NOT NULL,
    category_name character varying(100) NOT NULL,
    description text,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: categories_category_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.categories ALTER COLUMN category_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.categories_category_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: email_otps; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_otps (
    otp_id bigint NOT NULL,
    email character varying(255) NOT NULL,
    otp_hash character varying(255) NOT NULL,
    signup_payload jsonb DEFAULT '{}'::jsonb,
    expires_at timestamp with time zone NOT NULL,
    attempts smallint DEFAULT 0 NOT NULL,
    resend_count smallint DEFAULT 1 NOT NULL,
    last_sent_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: email_otps_otp_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.email_otps_otp_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: email_otps_otp_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.email_otps_otp_id_seq OWNED BY public.email_otps.otp_id;


--
-- Name: librarians; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.librarians (
    user_id bigint NOT NULL,
    employee_number character varying(50)
);


--
-- Name: notifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notifications (
    notification_id bigint NOT NULL,
    user_id bigint NOT NULL,
    type character varying(100) NOT NULL,
    title character varying(255) NOT NULL,
    message text NOT NULL,
    related_entity_type character varying(100),
    related_entity_id bigint,
    read_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: notifications_notification_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.notifications_notification_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: notifications_notification_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.notifications_notification_id_seq OWNED BY public.notifications.notification_id;


--
-- Name: payments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payments (
    payment_id bigint NOT NULL,
    penalty_id bigint NOT NULL,
    amount numeric(10,2) NOT NULL,
    payment_method character varying(30) DEFAULT 'Cash'::character varying NOT NULL,
    payment_status character varying(20) DEFAULT 'Pending'::character varying NOT NULL,
    transaction_reference character varying(150),
    receipt_no character varying(100),
    paid_at timestamp with time zone,
    received_by bigint,
    remarks text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT payments_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT payments_payment_method_check CHECK (((payment_method)::text = ANY (ARRAY[('Cash'::character varying)::text, ('Bank Transfer'::character varying)::text, ('Online'::character varying)::text, ('Other'::character varying)::text]))),
    CONSTRAINT payments_payment_status_check CHECK (((payment_status)::text = ANY (ARRAY[('Pending'::character varying)::text, ('Completed'::character varying)::text, ('Failed'::character varying)::text, ('Refunded'::character varying)::text])))
);


--
-- Name: payments_payment_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.payments ALTER COLUMN payment_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.payments_payment_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: penalties; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.penalties (
    penalty_id bigint NOT NULL,
    borrow_id bigint NOT NULL,
    return_id bigint,
    penalty_type character varying(20) NOT NULL,
    reason text NOT NULL,
    amount numeric(10,2) NOT NULL,
    status character varying(20) DEFAULT 'Unpaid'::character varying NOT NULL,
    created_by bigint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    waived_by bigint,
    waived_at timestamp with time zone,
    waive_remarks text,
    remarks text,
    CONSTRAINT penalties_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT penalties_penalty_type_check CHECK (((penalty_type)::text = ANY (ARRAY[('Late Return'::character varying)::text, ('Lost Book'::character varying)::text, ('Damaged Book'::character varying)::text]))),
    CONSTRAINT penalties_status_check CHECK (((status)::text = ANY (ARRAY[('Unpaid'::character varying)::text, ('Partially Paid'::character varying)::text, ('Paid'::character varying)::text, ('Waived'::character varying)::text])))
);


--
-- Name: penalties_penalty_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.penalties ALTER COLUMN penalty_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.penalties_penalty_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: renewals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.renewals (
    renewal_id bigint NOT NULL,
    borrow_id bigint NOT NULL,
    requested_at timestamp with time zone DEFAULT now() NOT NULL,
    old_due_date date NOT NULL,
    requested_duration_days smallint NOT NULL,
    requested_due_date date NOT NULL,
    renewal_status character varying(20) DEFAULT 'Pending'::character varying NOT NULL,
    reviewed_by bigint,
    reviewed_at timestamp with time zone,
    new_due_date date,
    remarks text,
    CONSTRAINT renewals_renewal_status_check CHECK (((renewal_status)::text = ANY (ARRAY[('Pending'::character varying)::text, ('Approved'::character varying)::text, ('Rejected'::character varying)::text, ('Cancelled'::character varying)::text]))),
    CONSTRAINT renewals_requested_duration_days_check CHECK (((requested_duration_days >= 1) AND (requested_duration_days <= 60)))
);


--
-- Name: renewals_renewal_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.renewals ALTER COLUMN renewal_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.renewals_renewal_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: reservations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reservations (
    reservation_id bigint NOT NULL,
    user_id bigint NOT NULL,
    book_id bigint NOT NULL,
    reservation_date timestamp with time zone DEFAULT now() NOT NULL,
    status character varying(20) DEFAULT 'Waiting'::character varying NOT NULL,
    expires_at timestamp with time zone,
    closed_at timestamp with time zone,
    remarks text,
    CONSTRAINT reservations_status_check CHECK (((status)::text = ANY (ARRAY[('Waiting'::character varying)::text, ('Ready'::character varying)::text, ('Fulfilled'::character varying)::text, ('Cancelled'::character varying)::text, ('Expired'::character varying)::text])))
);


--
-- Name: reservations_reservation_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.reservations ALTER COLUMN reservation_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.reservations_reservation_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: returned_books; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.returned_books (
    return_id bigint NOT NULL,
    borrow_id bigint NOT NULL,
    return_date timestamp with time zone DEFAULT now() NOT NULL,
    condition_status character varying(20) NOT NULL,
    days_overdue integer DEFAULT 0 NOT NULL,
    received_by bigint NOT NULL,
    remarks text,
    CONSTRAINT returned_books_condition_status_check CHECK (((condition_status)::text = ANY (ARRAY[('Good'::character varying)::text, ('Damaged'::character varying)::text, ('Lost'::character varying)::text]))),
    CONSTRAINT returned_books_days_overdue_check CHECK ((days_overdue >= 0))
);


--
-- Name: returned_books_return_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.returned_books ALTER COLUMN return_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.returned_books_return_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: student_verifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.student_verifications (
    verification_id bigint NOT NULL,
    user_id bigint NOT NULL,
    term_id bigint NOT NULL,
    proof_file text NOT NULL,
    status character varying(20) DEFAULT 'Pending'::character varying NOT NULL,
    submitted_at timestamp with time zone DEFAULT now() NOT NULL,
    reviewed_by bigint,
    reviewed_at timestamp with time zone,
    valid_from date,
    valid_until date,
    remarks text,
    CONSTRAINT chk_verification_review_fields CHECK (((((status)::text = 'Pending'::text) AND (reviewed_by IS NULL) AND (reviewed_at IS NULL)) OR (((status)::text = ANY ((ARRAY['Approved'::character varying, 'Rejected'::character varying, 'Expired'::character varying])::text[])) AND (reviewed_by IS NOT NULL) AND (reviewed_at IS NOT NULL)))),
    CONSTRAINT student_verifications_check CHECK (((valid_from IS NULL) OR (valid_until IS NULL) OR (valid_until >= valid_from))),
    CONSTRAINT student_verifications_status_check CHECK (((status)::text = ANY ((ARRAY['Pending'::character varying, 'Approved'::character varying, 'Rejected'::character varying, 'Expired'::character varying])::text[])))
);


--
-- Name: student_verifications_verification_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.student_verifications ALTER COLUMN verification_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.student_verifications_verification_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: students; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.students (
    user_id bigint NOT NULL,
    student_number character varying(20) NOT NULL,
    college character varying(150),
    course character varying(150),
    year_level smallint,
    student_type character varying(20) DEFAULT 'Regular'::character varying NOT NULL,
    middle_name character varying(100),
    suffix character varying(100),
    CONSTRAINT students_student_type_check CHECK (((student_type)::text = ANY (ARRAY[('Regular'::character varying)::text, ('Irregular'::character varying)::text, ('Transferee'::character varying)::text]))),
    CONSTRAINT students_year_level_check CHECK (((year_level >= 1) AND (year_level <= 6)))
);


--
-- Name: suspensions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.suspensions (
    suspension_id bigint NOT NULL,
    user_id bigint NOT NULL,
    reason_type character varying(30) NOT NULL,
    reason_details text NOT NULL,
    borrow_id bigint,
    suspended_by bigint NOT NULL,
    start_date date NOT NULL,
    end_date date,
    status character varying(20) DEFAULT 'Active'::character varying NOT NULL,
    lifted_by bigint,
    lifted_at timestamp with time zone,
    lift_remarks text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT suspensions_check CHECK (((end_date IS NULL) OR (end_date >= start_date))),
    CONSTRAINT suspensions_status_check CHECK (((status)::text = ANY (ARRAY[('Active'::character varying)::text, ('Lifted'::character varying)::text, ('Expired'::character varying)::text])))
);


--
-- Name: suspensions_suspension_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.suspensions ALTER COLUMN suspension_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.suspensions_suspension_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: user_category_preferences; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_category_preferences (
    preference_id bigint NOT NULL,
    user_id bigint NOT NULL,
    category_id bigint NOT NULL
);


--
-- Name: user_category_preferences_preference_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.user_category_preferences ALTER COLUMN preference_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.user_category_preferences_preference_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    user_id bigint NOT NULL,
    first_name character varying(100) NOT NULL,
    last_name character varying(100) NOT NULL,
    email character varying(255) NOT NULL,
    password_hash text NOT NULL,
    role character varying(20) NOT NULL,
    status character varying(20) DEFAULT 'Active'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    email_verified boolean DEFAULT false NOT NULL,
    terms_accepted_at timestamp with time zone,
    privacy_policy_accepted_at timestamp with time zone,
    CONSTRAINT users_role_check CHECK (((role)::text = ANY (ARRAY[('Student'::character varying)::text, ('Librarian'::character varying)::text, ('Admin'::character varying)::text]))),
    CONSTRAINT users_status_check CHECK (((status)::text = ANY (ARRAY[('Active'::character varying)::text, ('Inactive'::character varying)::text, ('Suspended'::character varying)::text])))
);


--
-- Name: users_user_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.users ALTER COLUMN user_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.users_user_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: v_user_active_penalties; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_user_active_penalties AS
 SELECT br.user_id,
    p.penalty_id,
    p.borrow_id,
    p.penalty_type,
    p.amount,
    (COALESCE(sum(pay.amount) FILTER (WHERE ((pay.payment_status)::text = 'Completed'::text)), 0.00))::numeric(10,2) AS amount_paid,
    ((p.amount - COALESCE(sum(pay.amount) FILTER (WHERE ((pay.payment_status)::text = 'Completed'::text)), 0.00)))::numeric(10,2) AS balance,
    p.status
   FROM (((public.penalties p
     JOIN public.borrowed_books bb ON ((bb.borrow_id = p.borrow_id)))
     JOIN public.borrow_requests br ON ((br.request_id = bb.request_id)))
     LEFT JOIN public.payments pay ON ((pay.penalty_id = p.penalty_id)))
  WHERE ((p.status)::text = ANY (ARRAY['Unpaid'::text, 'Partially Paid'::text]))
  GROUP BY br.user_id, p.penalty_id, p.borrow_id, p.penalty_type, p.amount, p.status;


--
-- Name: email_otps otp_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_otps ALTER COLUMN otp_id SET DEFAULT nextval('public.email_otps_otp_id_seq'::regclass);


--
-- Name: notifications notification_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications ALTER COLUMN notification_id SET DEFAULT nextval('public.notifications_notification_id_seq'::regclass);


--
-- Name: academic_terms academic_terms_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_terms
    ADD CONSTRAINT academic_terms_pkey PRIMARY KEY (term_id);


--
-- Name: academic_terms academic_terms_term_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_terms
    ADD CONSTRAINT academic_terms_term_name_key UNIQUE (term_name);


--
-- Name: admins admins_employee_number_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admins
    ADD CONSTRAINT admins_employee_number_key UNIQUE (employee_number);


--
-- Name: admins admins_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admins
    ADD CONSTRAINT admins_pkey PRIMARY KEY (user_id);


--
-- Name: audit_logs audit_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_pkey PRIMARY KEY (audit_id);


--
-- Name: authors authors_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.authors
    ADD CONSTRAINT authors_pkey PRIMARY KEY (author_id);


--
-- Name: book_copies book_copies_accession_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.book_copies
    ADD CONSTRAINT book_copies_accession_no_key UNIQUE (accession_no);


--
-- Name: book_copies book_copies_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.book_copies
    ADD CONSTRAINT book_copies_pkey PRIMARY KEY (copy_id);


--
-- Name: books books_isbn_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.books
    ADD CONSTRAINT books_isbn_key UNIQUE (isbn);


--
-- Name: books books_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.books
    ADD CONSTRAINT books_pkey PRIMARY KEY (book_id);


--
-- Name: borrow_requests borrow_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.borrow_requests
    ADD CONSTRAINT borrow_requests_pkey PRIMARY KEY (request_id);


--
-- Name: borrow_requests borrow_requests_request_id_book_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.borrow_requests
    ADD CONSTRAINT borrow_requests_request_id_book_id_key UNIQUE (request_id, book_id);


--
-- Name: borrowed_books borrowed_books_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.borrowed_books
    ADD CONSTRAINT borrowed_books_pkey PRIMARY KEY (borrow_id);


--
-- Name: borrowed_books borrowed_books_request_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.borrowed_books
    ADD CONSTRAINT borrowed_books_request_id_key UNIQUE (request_id);


--
-- Name: categories categories_category_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.categories
    ADD CONSTRAINT categories_category_name_key UNIQUE (category_name);


--
-- Name: categories categories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.categories
    ADD CONSTRAINT categories_pkey PRIMARY KEY (category_id);


--
-- Name: email_otps email_otps_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_otps
    ADD CONSTRAINT email_otps_pkey PRIMARY KEY (otp_id);


--
-- Name: librarians librarians_employee_number_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.librarians
    ADD CONSTRAINT librarians_employee_number_key UNIQUE (employee_number);


--
-- Name: librarians librarians_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.librarians
    ADD CONSTRAINT librarians_pkey PRIMARY KEY (user_id);


--
-- Name: notifications notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (notification_id);


--
-- Name: payments payments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_pkey PRIMARY KEY (payment_id);


--
-- Name: payments payments_receipt_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_receipt_no_key UNIQUE (receipt_no);


--
-- Name: penalties penalties_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.penalties
    ADD CONSTRAINT penalties_pkey PRIMARY KEY (penalty_id);


--
-- Name: renewals renewals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.renewals
    ADD CONSTRAINT renewals_pkey PRIMARY KEY (renewal_id);


--
-- Name: reservations reservations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reservations
    ADD CONSTRAINT reservations_pkey PRIMARY KEY (reservation_id);


--
-- Name: returned_books returned_books_borrow_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.returned_books
    ADD CONSTRAINT returned_books_borrow_id_key UNIQUE (borrow_id);


--
-- Name: returned_books returned_books_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.returned_books
    ADD CONSTRAINT returned_books_pkey PRIMARY KEY (return_id);


--
-- Name: student_verifications student_verifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_verifications
    ADD CONSTRAINT student_verifications_pkey PRIMARY KEY (verification_id);


--
-- Name: students students_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.students
    ADD CONSTRAINT students_pkey PRIMARY KEY (user_id);


--
-- Name: students students_student_number_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.students
    ADD CONSTRAINT students_student_number_key UNIQUE (student_number);


--
-- Name: suspensions suspensions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.suspensions
    ADD CONSTRAINT suspensions_pkey PRIMARY KEY (suspension_id);


--
-- Name: book_copies uq_book_copies_book_copy; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.book_copies
    ADD CONSTRAINT uq_book_copies_book_copy UNIQUE (book_id, copy_id);


--
-- Name: email_otps uq_email_otps_email; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_otps
    ADD CONSTRAINT uq_email_otps_email UNIQUE (email);


--
-- Name: returned_books uq_return_id_borrow_id; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.returned_books
    ADD CONSTRAINT uq_return_id_borrow_id UNIQUE (return_id, borrow_id);


--
-- Name: student_verifications uq_student_verifications_user_term; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_verifications
    ADD CONSTRAINT uq_student_verifications_user_term UNIQUE (user_id, term_id);


--
-- Name: user_category_preferences user_category_preferences_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_category_preferences
    ADD CONSTRAINT user_category_preferences_pkey PRIMARY KEY (preference_id);


--
-- Name: user_category_preferences user_category_preferences_user_id_category_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_category_preferences
    ADD CONSTRAINT user_category_preferences_user_id_category_id_key UNIQUE (user_id, category_id);


--
-- Name: users users_email_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_email_key UNIQUE (email);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (user_id);


--
-- Name: idx_audit_logs_action; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_audit_logs_action ON public.audit_logs USING btree (action, created_at DESC);


--
-- Name: idx_audit_logs_actor; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_audit_logs_actor ON public.audit_logs USING btree (actor_user_id, created_at DESC);


--
-- Name: idx_audit_logs_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_audit_logs_created_at ON public.audit_logs USING btree (created_at DESC);


--
-- Name: idx_audit_logs_entity; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_audit_logs_entity ON public.audit_logs USING btree (entity_table, entity_id);


--
-- Name: idx_books_author; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_books_author ON public.books USING btree (author_id);


--
-- Name: idx_books_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_books_category ON public.books USING btree (category_id);


--
-- Name: idx_borrow_requests_book_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_borrow_requests_book_status ON public.borrow_requests USING btree (book_id, status);


--
-- Name: idx_borrow_requests_status_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_borrow_requests_status_date ON public.borrow_requests USING btree (status, request_date);


--
-- Name: idx_borrow_requests_user_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_borrow_requests_user_status ON public.borrow_requests USING btree (user_id, status);


--
-- Name: idx_borrowed_books_due_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_borrowed_books_due_status ON public.borrowed_books USING btree (due_date, status);


--
-- Name: idx_borrowed_books_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_borrowed_books_status ON public.borrowed_books USING btree (status);


--
-- Name: idx_copies_book; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_copies_book ON public.book_copies USING btree (book_id);


--
-- Name: idx_copies_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_copies_status ON public.book_copies USING btree (book_id, status);


--
-- Name: idx_email_otps_email; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_email_otps_email ON public.email_otps USING btree (lower((email)::text));


--
-- Name: idx_notifications_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_notifications_created_at ON public.notifications USING btree (created_at DESC);


--
-- Name: idx_notifications_read_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_notifications_read_at ON public.notifications USING btree (read_at);


--
-- Name: idx_notifications_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_notifications_user_id ON public.notifications USING btree (user_id);


--
-- Name: idx_payments_penalty_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payments_penalty_id ON public.payments USING btree (penalty_id);


--
-- Name: idx_payments_penalty_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payments_penalty_status ON public.payments USING btree (penalty_id, payment_status);


--
-- Name: idx_penalties_borrow; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_penalties_borrow ON public.penalties USING btree (borrow_id);


--
-- Name: idx_penalties_borrow_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_penalties_borrow_id ON public.penalties USING btree (borrow_id);


--
-- Name: idx_penalties_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_penalties_status ON public.penalties USING btree (status);


--
-- Name: idx_reservations_book_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_reservations_book_status ON public.reservations USING btree (book_id, status);


--
-- Name: idx_returned_books_return_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_returned_books_return_date ON public.returned_books USING btree (return_date);


--
-- Name: idx_student_verifications_user_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_student_verifications_user_status ON public.student_verifications USING btree (user_id, status);


--
-- Name: idx_suspensions_user_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_suspensions_user_status ON public.suspensions USING btree (user_id, status);


--
-- Name: uq_borrow_requests_active_per_book; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_borrow_requests_active_per_book ON public.borrow_requests USING btree (user_id, book_id) WHERE ((status)::text = ANY (ARRAY['Pending'::text, 'Approved'::text]));


--
-- Name: uq_borrowed_books_active_copy; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_borrowed_books_active_copy ON public.borrowed_books USING btree (book_id, copy_id) WHERE ((status)::text = ANY (ARRAY['Reserved'::text, 'Borrowed'::text]));


--
-- Name: borrow_requests trg_check_no_active_penalty; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_check_no_active_penalty BEFORE INSERT ON public.borrow_requests FOR EACH ROW EXECUTE FUNCTION public.fn_check_no_active_penalty();


--
-- Name: borrow_requests trg_check_student_borrow_eligibility; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_check_student_borrow_eligibility BEFORE INSERT OR UPDATE OF user_id ON public.borrow_requests FOR EACH ROW EXECUTE FUNCTION public.fn_check_student_borrow_eligibility();


--
-- Name: student_verifications trg_check_verification_reviewer; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_check_verification_reviewer BEFORE INSERT OR UPDATE ON public.student_verifications FOR EACH ROW EXECUTE FUNCTION public.fn_check_verification_reviewer();


--
-- Name: academic_terms trg_prestar_audit_academic_terms; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_prestar_audit_academic_terms AFTER INSERT OR DELETE OR UPDATE ON public.academic_terms FOR EACH ROW EXECUTE FUNCTION public.fn_prestar_audit_log();


--
-- Name: admins trg_prestar_audit_admins; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_prestar_audit_admins AFTER INSERT OR DELETE OR UPDATE ON public.admins FOR EACH ROW EXECUTE FUNCTION public.fn_prestar_audit_log();


--
-- Name: authors trg_prestar_audit_authors; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_prestar_audit_authors AFTER INSERT OR DELETE OR UPDATE ON public.authors FOR EACH ROW EXECUTE FUNCTION public.fn_prestar_audit_log();


--
-- Name: book_copies trg_prestar_audit_book_copies; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_prestar_audit_book_copies AFTER INSERT OR DELETE OR UPDATE ON public.book_copies FOR EACH ROW EXECUTE FUNCTION public.fn_prestar_audit_log();


--
-- Name: books trg_prestar_audit_books; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_prestar_audit_books AFTER INSERT OR DELETE OR UPDATE ON public.books FOR EACH ROW EXECUTE FUNCTION public.fn_prestar_audit_log();


--
-- Name: borrow_requests trg_prestar_audit_borrow_requests; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_prestar_audit_borrow_requests AFTER INSERT OR DELETE OR UPDATE ON public.borrow_requests FOR EACH ROW EXECUTE FUNCTION public.fn_prestar_audit_log();


--
-- Name: borrowed_books trg_prestar_audit_borrowed_books; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_prestar_audit_borrowed_books AFTER INSERT OR DELETE OR UPDATE ON public.borrowed_books FOR EACH ROW EXECUTE FUNCTION public.fn_prestar_audit_log();


--
-- Name: categories trg_prestar_audit_categories; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_prestar_audit_categories AFTER INSERT OR DELETE OR UPDATE ON public.categories FOR EACH ROW EXECUTE FUNCTION public.fn_prestar_audit_log();


--
-- Name: librarians trg_prestar_audit_librarians; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_prestar_audit_librarians AFTER INSERT OR DELETE OR UPDATE ON public.librarians FOR EACH ROW EXECUTE FUNCTION public.fn_prestar_audit_log();


--
-- Name: payments trg_prestar_audit_payments; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_prestar_audit_payments AFTER INSERT OR DELETE OR UPDATE ON public.payments FOR EACH ROW EXECUTE FUNCTION public.fn_prestar_audit_log();


--
-- Name: penalties trg_prestar_audit_penalties; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_prestar_audit_penalties AFTER INSERT OR DELETE OR UPDATE ON public.penalties FOR EACH ROW EXECUTE FUNCTION public.fn_prestar_audit_log();


--
-- Name: renewals trg_prestar_audit_renewals; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_prestar_audit_renewals AFTER INSERT OR DELETE OR UPDATE ON public.renewals FOR EACH ROW EXECUTE FUNCTION public.fn_prestar_audit_log();


--
-- Name: reservations trg_prestar_audit_reservations; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_prestar_audit_reservations AFTER INSERT OR DELETE OR UPDATE ON public.reservations FOR EACH ROW EXECUTE FUNCTION public.fn_prestar_audit_log();


--
-- Name: returned_books trg_prestar_audit_returned_books; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_prestar_audit_returned_books AFTER INSERT OR DELETE OR UPDATE ON public.returned_books FOR EACH ROW EXECUTE FUNCTION public.fn_prestar_audit_log();


--
-- Name: student_verifications trg_prestar_audit_student_verifications; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_prestar_audit_student_verifications AFTER INSERT OR DELETE OR UPDATE ON public.student_verifications FOR EACH ROW EXECUTE FUNCTION public.fn_prestar_audit_log();


--
-- Name: students trg_prestar_audit_students; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_prestar_audit_students AFTER INSERT OR DELETE OR UPDATE ON public.students FOR EACH ROW EXECUTE FUNCTION public.fn_prestar_audit_log();


--
-- Name: suspensions trg_prestar_audit_suspensions; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_prestar_audit_suspensions AFTER INSERT OR DELETE OR UPDATE ON public.suspensions FOR EACH ROW EXECUTE FUNCTION public.fn_prestar_audit_log();


--
-- Name: user_category_preferences trg_prestar_audit_user_category_preferences; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_prestar_audit_user_category_preferences AFTER INSERT OR DELETE OR UPDATE ON public.user_category_preferences FOR EACH ROW EXECUTE FUNCTION public.fn_prestar_audit_log();


--
-- Name: users trg_prestar_audit_users; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_prestar_audit_users AFTER INSERT OR DELETE OR UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION public.fn_prestar_audit_log();


--
-- Name: admins admins_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admins
    ADD CONSTRAINT admins_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(user_id) ON DELETE CASCADE;


--
-- Name: audit_logs audit_logs_actor_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_actor_user_id_fkey FOREIGN KEY (actor_user_id) REFERENCES public.users(user_id) ON DELETE SET NULL;


--
-- Name: borrow_requests borrow_requests_book_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.borrow_requests
    ADD CONSTRAINT borrow_requests_book_id_fkey FOREIGN KEY (book_id) REFERENCES public.books(book_id);


--
-- Name: borrow_requests borrow_requests_reviewed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.borrow_requests
    ADD CONSTRAINT borrow_requests_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES public.users(user_id);


--
-- Name: borrow_requests borrow_requests_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.borrow_requests
    ADD CONSTRAINT borrow_requests_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.students(user_id);


--
-- Name: borrowed_books borrowed_books_assigned_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.borrowed_books
    ADD CONSTRAINT borrowed_books_assigned_by_fkey FOREIGN KEY (assigned_by) REFERENCES public.users(user_id);


--
-- Name: borrowed_books borrowed_books_book_id_copy_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.borrowed_books
    ADD CONSTRAINT borrowed_books_book_id_copy_id_fkey FOREIGN KEY (book_id, copy_id) REFERENCES public.book_copies(book_id, copy_id);


--
-- Name: borrowed_books borrowed_books_issued_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.borrowed_books
    ADD CONSTRAINT borrowed_books_issued_by_fkey FOREIGN KEY (issued_by) REFERENCES public.users(user_id);


--
-- Name: borrowed_books borrowed_books_request_id_book_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.borrowed_books
    ADD CONSTRAINT borrowed_books_request_id_book_id_fkey FOREIGN KEY (request_id, book_id) REFERENCES public.borrow_requests(request_id, book_id);


--
-- Name: books fk_books_author; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.books
    ADD CONSTRAINT fk_books_author FOREIGN KEY (author_id) REFERENCES public.authors(author_id) ON DELETE RESTRICT;


--
-- Name: books fk_books_category; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.books
    ADD CONSTRAINT fk_books_category FOREIGN KEY (category_id) REFERENCES public.categories(category_id) ON DELETE RESTRICT;


--
-- Name: book_copies fk_copies_book; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.book_copies
    ADD CONSTRAINT fk_copies_book FOREIGN KEY (book_id) REFERENCES public.books(book_id) ON DELETE RESTRICT;


--
-- Name: penalties fk_penalty_return_same_borrow; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.penalties
    ADD CONSTRAINT fk_penalty_return_same_borrow FOREIGN KEY (return_id, borrow_id) REFERENCES public.returned_books(return_id, borrow_id);


--
-- Name: librarians librarians_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.librarians
    ADD CONSTRAINT librarians_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(user_id) ON DELETE CASCADE;


--
-- Name: notifications notifications_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(user_id) ON DELETE CASCADE;


--
-- Name: payments payments_penalty_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_penalty_id_fkey FOREIGN KEY (penalty_id) REFERENCES public.penalties(penalty_id);


--
-- Name: payments payments_received_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_received_by_fkey FOREIGN KEY (received_by) REFERENCES public.users(user_id);


--
-- Name: penalties penalties_borrow_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.penalties
    ADD CONSTRAINT penalties_borrow_id_fkey FOREIGN KEY (borrow_id) REFERENCES public.borrowed_books(borrow_id);


--
-- Name: penalties penalties_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.penalties
    ADD CONSTRAINT penalties_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(user_id);


--
-- Name: penalties penalties_waived_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.penalties
    ADD CONSTRAINT penalties_waived_by_fkey FOREIGN KEY (waived_by) REFERENCES public.users(user_id);


--
-- Name: renewals renewals_borrow_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.renewals
    ADD CONSTRAINT renewals_borrow_id_fkey FOREIGN KEY (borrow_id) REFERENCES public.borrowed_books(borrow_id);


--
-- Name: renewals renewals_reviewed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.renewals
    ADD CONSTRAINT renewals_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES public.users(user_id);


--
-- Name: reservations reservations_book_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reservations
    ADD CONSTRAINT reservations_book_id_fkey FOREIGN KEY (book_id) REFERENCES public.books(book_id);


--
-- Name: reservations reservations_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reservations
    ADD CONSTRAINT reservations_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.students(user_id);


--
-- Name: returned_books returned_books_borrow_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.returned_books
    ADD CONSTRAINT returned_books_borrow_id_fkey FOREIGN KEY (borrow_id) REFERENCES public.borrowed_books(borrow_id);


--
-- Name: returned_books returned_books_received_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.returned_books
    ADD CONSTRAINT returned_books_received_by_fkey FOREIGN KEY (received_by) REFERENCES public.users(user_id);


--
-- Name: student_verifications student_verifications_reviewed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_verifications
    ADD CONSTRAINT student_verifications_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES public.users(user_id);


--
-- Name: student_verifications student_verifications_term_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_verifications
    ADD CONSTRAINT student_verifications_term_id_fkey FOREIGN KEY (term_id) REFERENCES public.academic_terms(term_id);


--
-- Name: student_verifications student_verifications_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_verifications
    ADD CONSTRAINT student_verifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.students(user_id);


--
-- Name: students students_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.students
    ADD CONSTRAINT students_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(user_id) ON DELETE CASCADE;


--
-- Name: suspensions suspensions_borrow_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.suspensions
    ADD CONSTRAINT suspensions_borrow_id_fkey FOREIGN KEY (borrow_id) REFERENCES public.borrowed_books(borrow_id);


--
-- Name: suspensions suspensions_lifted_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.suspensions
    ADD CONSTRAINT suspensions_lifted_by_fkey FOREIGN KEY (lifted_by) REFERENCES public.users(user_id);


--
-- Name: suspensions suspensions_suspended_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.suspensions
    ADD CONSTRAINT suspensions_suspended_by_fkey FOREIGN KEY (suspended_by) REFERENCES public.users(user_id);


--
-- Name: suspensions suspensions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.suspensions
    ADD CONSTRAINT suspensions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.students(user_id);


--
-- Name: user_category_preferences user_category_preferences_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_category_preferences
    ADD CONSTRAINT user_category_preferences_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.categories(category_id);


--
-- Name: user_category_preferences user_category_preferences_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_category_preferences
    ADD CONSTRAINT user_category_preferences_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(user_id);


--
-- PostgreSQL database dump complete
--


