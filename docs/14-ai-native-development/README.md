# AI-Native Development

How ClawAI's AI-native engineering operating system works, and how to extend it.
The system lets any human or AI agent understand and safely modify the repo
without loading everything, guessing architecture, or inventing facts.

Overview + delivered/tracked status: [`docs/features/ai-native-engineering-os/`](../features/ai-native-engineering-os/README.md).

## Contents

- [Canonical authority](canonical-authority.md)
- [How context resolution works](how-context-resolution-works.md)
- [How manifests are generated](how-manifests-are-generated.md)
- [Knowledge generator architecture](knowledge-generator-architecture.md)
- [Knowledge ranking algorithm](knowledge-ranking-algorithm.md)
- [Generated-file policy](generated-file-policy.md)
- [Contradiction & staleness policy](contradiction-and-staleness-policy.md)
- [How to add a rule](how-to-add-a-rule.md)
- [How to add a skill](how-to-add-a-skill.md)
- [How to add an agent role](how-to-add-an-agent-role.md)
- [How to add an AI-family router](how-to-add-an-ai-family-router.md)
- [Troubleshooting context resolution](troubleshooting-context-resolution.md)

## Sub-agents: how many

At least **4 to 5 running, never idle**: one big task in 4 to 5 parts, 3 to 4 tasks in about 3 parts each, the next part
starting as one ends. Canonical wording and safety limits:
[rules/48 item 10](../../rules/48-lint-and-test-only-what-changed.md).
