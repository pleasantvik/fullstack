# Runbook — production server

Every command that builds or changes production, in the order it was run.
Written during the first, by-hand deploy (1.9); the deploy script in 1.10 is
made from it. If a step here is wrong, fix it here before fixing it anywhere
else - this file is the source the automation copies.

Run everything from the VM, in `~/task-manager`. Each step says what the
output should look like; stop at the first step that doesn't match.

## 0. Sign in

The Identity Center session lasts 8 hours.

```bash
export AWS_PROFILE=tm-admin
export AWS_PAGER=""                  # print output; don't stop in `less` waiting for q
aws sso login --use-device-code      # approve in Windows with the passkey
aws sts get-caller-identity --query Arn --output text
```

Expect: `arn:aws:sts::416298942725:assumed-role/AWSReservedSSO_AdministratorAccess_…/Gator`

## 1. Security group

The instance's firewall, enforced by AWS outside the instance. Inbound:
port 80 only. No port 22 - shell access is through SSM (ADR 0011). Port 443 is
added at the TLS step. Free.

Not the VPC's `default` group: anything launched without a group lands there,
and its rules let all of its members reach each other. A named group says
what it is for.

```bash
VPC_ID=$(aws ec2 describe-vpcs --filters Name=is-default,Values=true \
  --query 'Vpcs[0].VpcId' --output text)
echo "$VPC_ID"
```

Expect: `vpc-` followed by hex. `None` means the region has no default VPC.

```bash
SG_ID=$(aws ec2 create-security-group \
  --group-name tm-web \
  --description "task-manager web server: HTTP in, no SSH (ADR 0011)" \
  --vpc-id "$VPC_ID" \
  --tag-specifications 'ResourceType=security-group,Tags=[{Key=Project,Value=task-manager}]' \
  --query GroupId --output text)
echo "$SG_ID"
```

Expect: `sg-` followed by hex. `InvalidGroup.Duplicate` means it already
exists - fetch its ID instead:
`aws ec2 describe-security-groups --filters Name=group-name,Values=tm-web --query 'SecurityGroups[0].GroupId' --output text`

```bash
aws ec2 authorize-security-group-ingress --group-id "$SG_ID" \
  --ip-permissions '[{"IpProtocol":"tcp","FromPort":80,"ToPort":80,"IpRanges":[{"CidrIp":"0.0.0.0/0","Description":"HTTP from anywhere"}]}]'
```

Expect: `"Return": true` and one rule in `SecurityGroupRules`.

Verify the whole group:

```bash
aws ec2 describe-security-groups --group-ids "$SG_ID" \
  --query 'SecurityGroups[0].{Name:GroupName,Inbound:IpPermissions[].[FromPort,IpRanges[].CidrIp],Outbound:IpPermissionsEgress[].IpProtocol}'
```

Expect: inbound only `80` from `0.0.0.0/0`; outbound `-1` (all traffic - the
server must reach apt, GHCR and Systems Manager).

**Undo:** `aws ec2 delete-security-group --group-id "$SG_ID"` (refused while an
instance still uses it).

## 2. Instance profile

Credentials for the SSM agent, without a key on the server: the instance gets
temporary credentials for this role from the metadata service, rotated
automatically. Three resources - the role (what it may do), its trust policy
(who may use it: the EC2 service), and the instance profile (the container a
launch attaches; it holds one role). Free.

Nothing beyond SSM. Permissions for later features (S3 in Milestone 2) are
added when those features are.

```bash
aws iam create-role --role-name tm-ec2 \
  --description "task-manager web server: SSM agent (ADR 0011)" \
  --tags Key=Project,Value=task-manager \
  --assume-role-policy-document '{
    "Version": "2012-10-17",
    "Statement": [{
      "Effect": "Allow",
      "Principal": { "Service": "ec2.amazonaws.com" },
      "Action": "sts:AssumeRole"
    }]
  }' \
  --query Role.Arn --output text
```

Expect: `arn:aws:iam::416298942725:role/tm-ec2`

```bash
aws iam attach-role-policy --role-name tm-ec2 \
  --policy-arn arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore
```

Expect: no output. Silence is success.

The console makes the instance profile for you when you create an EC2 role;
the CLI does not:

```bash
aws iam create-instance-profile --instance-profile-name tm-ec2 \
  --tags Key=Project,Value=task-manager \
  --query InstanceProfile.Arn --output text
aws iam add-role-to-instance-profile --instance-profile-name tm-ec2 --role-name tm-ec2
```

Expect: `arn:aws:iam::416298942725:instance-profile/tm-ec2`, then no output.

Verify:

```bash
aws iam get-instance-profile --instance-profile-name tm-ec2 \
  --query 'InstanceProfile.Roles[].RoleName' --output text
aws iam list-attached-role-policies --role-name tm-ec2 \
  --query 'AttachedPolicies[].PolicyName' --output text
```

Expect: `tm-ec2`, then `AmazonSSMManagedInstanceCore` - and nothing else.

**Undo** (in this order - each is refused while the next still depends on it):
`aws iam remove-role-from-instance-profile --instance-profile-name tm-ec2 --role-name tm-ec2`,
`aws iam delete-instance-profile --instance-profile-name tm-ec2`,
`aws iam detach-role-policy --role-name tm-ec2 --policy-arn arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore`,
`aws iam delete-role --role-name tm-ec2`.

## Resources

IDs are not secrets; they are what later steps and the deploy script need.

| Resource | ID | Created |
|---|---|---|
| Default VPC | `vpc-07be8f8eba0b23219` | existing |
| Security group `tm-web` | `sg-0464a198badf36beb` | 2026-12-17 |
| Inbound rule: tcp 80 from `0.0.0.0/0` | `sgr-0868af16a7e9a555c` | 2026-12-17 |
| IAM role `tm-ec2` | `arn:aws:iam::416298942725:role/tm-ec2` | 2026-12-17 |
| Instance profile `tm-ec2` | `arn:aws:iam::416298942725:instance-profile/tm-ec2` | 2026-12-17 |
