---
name: grafana-alerts-as-code
description: Maintain nypsi's Terraform-managed Grafana alert rules, reusable query-alert module, Discord routing, Backblaze state, and GitHub Actions deployment. Use when adding, changing, diagnosing, or deploying alerts under infra/grafana.
---

# Grafana alerts as code

Alert definitions live in `infra/grafana/alerts.tf`. Reuse
`infra/grafana/modules/query-alert-group` instead of writing complete
`grafana_rule_group` resources for each alert. Add an entry to an existing module's
`alerts` map for another alert on the same datasource and service, or add a module
instance for a new service/group.

## Architecture

- Grafana is `https://grafana.maxz.dev`, organization `1`.
- Datasources are looked up by the stable names `loki` and `prometheus`; do not
  hardcode their generated UIDs.
- Rules are placed in the Terraform-managed folder with UID `nypsi-alerts`.
- The existing `discord staff` contact point is imported and managed by Terraform.
  Rules reference it by name. Its webhook URL comes from the production GitHub
  environment secret `DISCORD_STAFF_WEBHOOK_URL` and is stored in private Terraform
  state.
- `infra/grafana/notifications.tf` provisions the Discord notification template from
  `discord.tmpl` and sets the contact point's Title and Message fields to use it.
- Rule UIDs are deterministic: `<uid_prefix>-<alert_map_key>`, with underscores in
  the key replaced by hyphens. Choose stable, unique prefixes and keys; changing
  either replaces the rule identity.
- Query A reads Loki or Prometheus, expression B reduces each returned series, and
  expression C applies the threshold.

Prometheus vector labels are preserved through the reduce and threshold expressions.
An expression grouped by `instance` therefore creates one alert instance per host.
Notification grouping is by `alertname` and `grafana_folder`, so simultaneous host
instances can appear together in one Discord notification while remaining distinct
Grafana alert instances. Include `{{ $labels.instance }}` in host summaries and
descriptions.

The Discord template uses an optional `discord_user_id` rule label to mention a
user only in firing notifications. TypeError and absent-log rules set this label;
the system resource group sets it through `common_labels` for all resource rules.
Other rules and resolved-only messages do not ping. Grafana 13.2 sends the Message field as
top-level content by default. Keep `use_embed_description` disabled: Discord does
not send mention notifications from embed descriptions.

## Important query-model constraint

Keep the Prometheus and Loki `jsonencode` models as separate conditional branches.
Do not merge maps whose corresponding values have different Terraform types. A mixed
conditional previously coerced Prometheus booleans to strings such as
`"instant":"true"`; Grafana rejected these because `instant` and `range` must be JSON
booleans. When changing the model, inspect the resulting JSON types, not only whether
Terraform validates.

Prometheus instant queries use native booleans `instant = true` and `range = false`.
Loki uses `queryType = "instant"`.

Host resource and log groups evaluate every five minutes. Resource queries use
fifteen-minute windows, error bursts count at least ten errors over fifteen
minutes, and missing-log detection checks thirty minutes. The critical TypeError
rule fires on any error log containing `TypeError` over fifteen minutes, without
a pending period, and repeats hourly. Its `or vector(0)` fallback makes an empty
window healthy. Backup health retains one-minute evaluation. For instant queries, `range_seconds` alone does not add
historical aggregation: set the window in PromQL/LogQL as well. CPU uses `rate`;
memory and disk average their gauges with `avg_over_time`.

## PostgreSQL backup health

The nypsi PostgreSQL backup is monitored through pgBackRest metrics in Prometheus.
The `Nypsi PostgreSQL Overview` dashboard is the reference for these queries. For
stanza `nypsi`, the relevant healthy values are:

- `pgbackrest_stanza_status` equals `0`.
- `pgbackrest_backup_last_error_status{backup_type="full"}` equals `0`.
- `pgbackrest_wal_archive_status` equals `1`.
- `pgbackrest_backup_since_last_completion_seconds{backup_type="full"}` remains
  below the chosen maximum backup age.

Filter every metric to `stanza="nypsi"`; the exporter may expose unrelated invalid
stanzas. Treat missing backup metrics as alerting so loss of the exporter is not
mistaken for a healthy backup.

The last-backup error metric describes the last backup recorded in the repository.
A newer run can abort before pgBackRest records it. The age condition can then
fire while the error metric still reads zero. For a missed full backup, check
`/var/log/pgbackrest/nypsi-backup.log` on Eugene for the abort reason.

PostgreSQL JSON logs in Loki report the archive command's exit code. For
`archive-push` exit code 104, inspect the PostgreSQL stderr log on Eugene
(`/var/lib/postgresql/18/main/log/postgresql-<weekday>.log`) for the underlying
repository error. Extract HTTP status codes or error categories when sharing
results, since the stderr log can include request metadata. Use
`pg_stat_archiver_archived_count` and `pg_stat_archiver_failed_count` in Prometheus
to distinguish intermittent retries from a stalled archiver.

## State and deployment

Terraform state is stored in the private Backblaze B2 bucket
`maxz-terraform-state`, key `nypsi/grafana/terraform.tfstate`, through the S3-compatible
endpoint for `eu-central-003`. B2 does not support the conditional writes required by
Terraform's native S3 lockfile. Do not run concurrent applies; the GitHub Actions
workflow serializes them with the `grafana-alerts` concurrency group.

Pull requests touching `infra/grafana/**` or the Grafana workflow only validate.
Pushes to `main` and manual workflow dispatches validate, plan, and apply. Deployment
uses production environment secrets `GRAFANA_AUTH`, `B2_APPLICATION_KEY_ID`, and
`B2_APPLICATION_KEY`; credentials must not be committed or required for PR validation.

Commit `infra/grafana/.terraform.lock.hcl`. Do not commit `.terraform/`, state files,
or saved plans.

## Verification

After edits, run:

```bash
terraform -chdir=infra/grafana fmt -recursive
terraform -chdir=infra/grafana init -backend=false -input=false
terraform -chdir=infra/grafana validate
make check
```

Use the nypsi Grafana MCP for read-only inspection of deployed rules and datasource
queries when diagnosing runtime errors. A local validation does not prove Grafana will
accept the provider-generated query model. Production changes take effect only after
the workflow applies on `main`; then check rule health after at least one evaluation
interval.
