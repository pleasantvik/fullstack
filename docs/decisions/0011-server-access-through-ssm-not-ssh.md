# 0011 — Server access through SSM Session Manager, not SSH

**Date:** 2026-12-17
**Status:** Accepted

## Context

1.9 puts the app on an EC2 instance. A person needs a shell on it, and 1.10's
deploy workflow needs to run commands on it. Whatever opens that door is the
server's most valuable attack surface.

## In plain terms

The server is a warehouse on a busy road. A guard on the pavement lets anyone
up to the loading bay and no further. A side door with a lock would let the
owner in - but thieves try it all night, and its key can be copied without
anyone knowing who used the copy. So there is no side door: a worker inside
keeps a phone line open to head office; the owner shows head office a badge
and fingerprint, is put through, and the call log records the name. If the
worker hangs up, the emergency hatch is the only way in.

| Story | Project |
|---|---|
| warehouse, busy road | EC2 instance, the internet |
| guard on the pavement, loading bay | security group, port 80 |
| side door with a lock, its key | SSH on port 22, the private key |
| thieves trying it | bots scanning port 22 |
| worker with the phone line, head office | `amazon-ssm-agent`, Systems Manager |
| badge and fingerprint, call log | Gator's sign-in with the passkey, CloudTrail |
| worker hanging up, emergency hatch | agent stopped, EC2 serial console |

Where it breaks: the guard checks only door numbers and addresses, never who
you are; and head office relays keystrokes - nobody is carried inside.

## Options

**SSH, port 22 open to the internet.** Standard, and scanned within minutes.
Needs a key pair: a long-lived private key that can leak, with no record of
who used it - and 1.10 would put a copy in GitHub secrets.

**SSH, port 22 open to one IP.** Much smaller exposure, but a home connection's
address changes (and under CGNAT is shared), locking us out; and GitHub's
runners use many changing ranges, so 1.10 would reopen it to everyone.

**SSM Session Manager.** `amazon-ssm-agent` on the instance connects outbound
to Systems Manager; `aws ssm start-session` reaches it through that connection.
No inbound port, IAM authentication with MFA, every session in CloudTrail.

## Decision

**SSM Session Manager. No inbound rule for port 22.** The instance gets an
instance profile with `AmazonSSMManagedInstanceCore`; the VM gets the Session
Manager plugin. 1.10 deploys with `aws ssm send-command`, authenticated by
GitHub OIDC - no stored key. SSH, when wanted, is tunnelled through SSM.

## Consequences

- No private key exists, on any machine or in any secret store.
- The agent is the only way in: if it stops, access falls back to the EC2
  serial console, or stopping the instance and reading its disk elsewhere.
- One more IAM role to understand, and a plugin to install in the VM.
- The security group's only inbound rules are 80 (now) and 443 (at TLS).
