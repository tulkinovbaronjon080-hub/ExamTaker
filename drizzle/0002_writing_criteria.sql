-- General English writing has new standard criteria: Task Achievement, Grammar, Vocabulary and Spelling, Punctuation.
-- First note on every marked writing which criteria its scores belong to, so old scores keep their own names.
UPDATE `attempts` SET `feedback` = json_set(`feedback`, '$.writingCriteria', json(coalesce(
  (SELECT json_extract(`tests`.`content`, '$.writing.rubric') FROM `tests` WHERE `tests`.`id` = `attempts`.`test_id`),
  '[{"name":"Task Achievement","max":5},{"name":"Organization & Coherence","max":5},{"name":"Vocabulary Use","max":5},{"name":"Grammar & Sentence Accuracy","max":5}]'
)))
WHERE json_extract(`feedback`, '$.writingRubric') IS NOT NULL AND json_extract(`feedback`, '$.writingCriteria') IS NULL;
--> statement-breakpoint
-- Then move the tests that have exactly the old standard criteria to the new ones. Criteria a teacher wrote stay.
UPDATE `tests` SET `content` = json_set(`content`, '$.writing.rubric', json(
  '[{"name":"Task Achievement","max":5},{"name":"Grammar","max":5},{"name":"Vocabulary and Spelling","max":5},{"name":"Punctuation","max":5}]'
))
WHERE json_extract(`content`, '$.format') = 'general' AND json_extract(`content`, '$.writing.rubric') =
  '[{"name":"Task Achievement","max":5},{"name":"Organization & Coherence","max":5},{"name":"Vocabulary Use","max":5},{"name":"Grammar & Sentence Accuracy","max":5}]';
