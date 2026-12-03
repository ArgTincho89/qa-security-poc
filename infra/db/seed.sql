-- QA Tracker schema + seed data.
-- Idempotent: safe to run repeatedly (drops and recreates tables).
-- All credentials below are FAKE demo credentials - not real.

DROP TABLE IF EXISTS comments;
DROP TABLE IF EXISTS tickets;
DROP TABLE IF EXISTS users;

CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  role TEXT NOT NULL
);

CREATE TABLE tickets (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  priority TEXT NOT NULL DEFAULT 'medium',
  assignee_id INT,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE comments (
  id SERIAL PRIMARY KEY,
  ticket_id INT NOT NULL,
  author TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- FAKE demo credentials - not real
INSERT INTO users (username, password, role) VALUES
  ('admin', 'admin123', 'admin'),
  ('qa1', 'qa123', 'qa'),
  ('dev1', 'dev123', 'dev');

INSERT INTO tickets (title, description, status, priority, assignee_id) VALUES
  ('Login button unresponsive on Safari', 'Login button does not respond to taps on Safari 17.4. Works on Chrome and Firefox.', 'open', 'high', 3),
  ('SQL error on search', 'Search endpoint returns a 500 when the query contains a single quote.', 'open', 'high', 3),
  ('Password reset email never arrives', 'Password reset request succeeds but the email never arrives.', 'in_progress', 'medium', 3),
  ('Checkout total ignores applied coupon', 'Applying a coupon updates the label but the order total is unchanged.', 'open', 'medium', 3),
  ('Profile avatar upload fails over 2MB', 'Uploading an avatar larger than 2MB fails with a generic error.', 'in_progress', 'low', 3),
  ('Dark mode toggle does not persist after refresh', 'Dark mode preference resets to light after a page refresh.', 'closed', 'low', 3),
  ('Session expires while user is still active', 'Users are logged out while actively using the app.', 'open', 'high', 2),
  ('Typo in welcome banner copy', 'Welcome banner reads "Welocme" instead of "Welcome".', 'closed', 'low', 2);

INSERT INTO comments (ticket_id, author, body) VALUES
  (1, 'qa1', 'Reproduced on Safari 17.4 (macOS). The click handler never fires; Chrome works.'),
  (1, 'dev1', 'Likely a pointer-events issue on the modal overlay. Investigating.'),
  (2, 'qa1', 'A single quote in the search box triggers a database error. Possible SQL injection.'),
  (3, 'dev1', 'The SMTP relay rejects the reset template. Checking credentials.'),
  (7, 'admin', 'Escalating: several users report being logged out mid-checkout.');