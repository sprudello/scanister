CREATE TABLE client_mutations (
  user_id TEXT NOT NULL REFERENCES users(id),
  client_mutation_id TEXT NOT NULL,
  result_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, client_mutation_id)
);
