-- French full-text configuration that ignores accents.
CREATE EXTENSION IF NOT EXISTS unaccent;--> statement-breakpoint
CREATE TEXT SEARCH CONFIGURATION folio_fr (COPY = french);--> statement-breakpoint
ALTER TEXT SEARCH CONFIGURATION folio_fr
  ALTER MAPPING FOR hword, hword_part, word WITH unaccent, french_stem;
