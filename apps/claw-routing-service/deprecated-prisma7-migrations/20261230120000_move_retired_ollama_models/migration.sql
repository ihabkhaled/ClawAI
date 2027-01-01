-- Ollama Cloud retires models (2027-01-07 and earlier). Admin role lists and the live router chain move to the
-- successor. A row whose role already names the successor is switched off instead of naming it twice.
-- Idempotent: a second run finds no old name. Prices are not touched: the old rows still price old receipts.

BEGIN;

CREATE TEMPORARY TABLE retired_model (old TEXT PRIMARY KEY, successor TEXT NOT NULL) ON COMMIT DROP;
INSERT INTO retired_model (old, successor) VALUES
  ('glm-5.2', 'glm-5.4'),
  ('kimi-k2.7-code', 'glm-5.4'),
  ('kimi-k2.6', 'glm-5.4'),
  ('muse-spark-open', 'glm-5.4'),
  ('deepseek-v4-pro', 'deepseek-v4.1-flash'),
  ('deepseek-v4-pro:0813', 'deepseek-v4.1-flash'),
  ('deepseek-v4-pro:preview', 'deepseek-v4.1-flash'),
  ('deepseek-v4-flash', 'deepseek-v4.1-flash'),
  ('deepseek-v4-flash:0731', 'deepseek-v4.1-flash'),
  ('deepseek-v4-flash:preview', 'deepseek-v4.1-flash'),
  ('qwen3.5:397b', 'glm-5.3'),
  ('glm-5.1', 'glm-5.4'),
  ('minimax-m2.7', 'minimax-m3'),
  ('mistral-large-3:675b', 'mistral-large-4'),
  ('nemotron-3-nano:30b', 'nemotron-3.5-super'),
  ('glm-5.2:cloud', 'glm-5.4'),
  ('kimi-k2.7-code:cloud', 'glm-5.4'),
  ('kimi-k2.6:cloud', 'glm-5.4'),
  ('muse-spark-open:cloud', 'glm-5.4'),
  ('deepseek-v4-pro:cloud', 'deepseek-v4.1-flash'),
  ('deepseek-v4-flash:cloud', 'deepseek-v4.1-flash'),
  ('glm-5.1:cloud', 'glm-5.4'),
  ('minimax-m2.7:cloud', 'minimax-m3');

WITH moved AS (
  SELECT a.id, r.successor,
         EXISTS (
           SELECT 1 FROM assistant_models AS o
           WHERE o.role = a.role AND o.provider = a.provider AND o.model_alias = r.successor
         ) OR row_number() OVER (PARTITION BY a.role, a.provider, r.successor ORDER BY a."order") > 1 AS duplicate
  FROM assistant_models AS a
  JOIN retired_model AS r ON r.old = a.model_alias
  WHERE a.provider IN ('OLLAMA', 'OLLAMA_CLOUD')
)
UPDATE assistant_models AS a
SET model_alias = m.successor,
    deployment_id = (
      SELECT d.id FROM model_deployments AS d
      WHERE d.provider = a.provider AND d.provider_model_id = m.successor
      ORDER BY d.id LIMIT 1
    ),
    enabled = a.enabled AND NOT m.duplicate,
    updated_at = CURRENT_TIMESTAMP
FROM moved AS m
WHERE a.id = m.id;

UPDATE router_chain_entries AS e
SET model_alias = r.successor,
    deployment_id = (
      SELECT d.id FROM model_deployments AS d
      WHERE d.provider = e.provider AND d.provider_model_id = r.successor
      ORDER BY d.id LIMIT 1
    ),
    updated_at = CURRENT_TIMESTAMP
FROM retired_model AS r, router_configurations AS c
WHERE c.id = e.configuration_id AND c.status = 'PUBLISHED'
  AND e.provider IN ('OLLAMA', 'OLLAMA_CLOUD') AND e.model_alias = r.old;

COMMIT;
