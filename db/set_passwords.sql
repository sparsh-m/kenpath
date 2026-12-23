-- Gives the database users their passwords from the environment. Safe to run again.
\getenv app APP_DB_PASSWORD
\getenv auditor AUDITOR_DB_PASSWORD
\getenv qa QA_DB_PASSWORD
ALTER ROLE wardpravah_app LOGIN PASSWORD :'app';
ALTER ROLE auditor LOGIN PASSWORD :'auditor';
ALTER ROLE wardpravah_qa LOGIN PASSWORD :'qa';
