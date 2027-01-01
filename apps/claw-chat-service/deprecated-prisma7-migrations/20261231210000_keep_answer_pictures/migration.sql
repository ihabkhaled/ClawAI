-- Other writers replace "metadata" with a copy read earlier, which wiped the picture-card record and let the
-- same answer be claimed, and paid for, twice (ADR-359). The record is kept whenever the new value lacks it,
-- and a finished one is never replaced by an older copy.
CREATE OR REPLACE FUNCTION "keep_answer_pictures"() RETURNS trigger AS $$
BEGIN
  IF jsonb_typeof(OLD."metadata") = 'object' AND OLD."metadata" ? 'answerPictures'
     AND (NEW."metadata" IS NULL OR jsonb_typeof(NEW."metadata") <> 'object'
          OR NOT NEW."metadata" ? 'answerPictures'
          OR OLD."metadata" -> 'answerPictures' ->> 'state' <> 'WORKING') THEN
    NEW."metadata" := CASE WHEN jsonb_typeof(NEW."metadata") = 'object' THEN NEW."metadata" ELSE '{}'::jsonb END
      || jsonb_build_object('answerPictures', OLD."metadata" -> 'answerPictures');
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "chat_messages_keep_answer_pictures"
  BEFORE UPDATE OF "metadata" ON "chat_messages"
  FOR EACH ROW EXECUTE FUNCTION "keep_answer_pictures"();
