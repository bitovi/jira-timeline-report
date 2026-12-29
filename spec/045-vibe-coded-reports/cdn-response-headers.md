# Response headers from code: a `bitovi/github-actions-deploy-static-site-to-aws` input

**Goal:** the app's HTML is served with `Cross-Origin-Opener-Policy: same-origin`, defined in this repo's
deploy workflow rather than created by hand in the AWS console.

## Why we need it

A custom report gets the viewer's Jira issues. `Connection-Allowlist` stops it using the network, but
windows can still `postMessage` each other. A page holding a handle to the app's tab can reach the
report frame inside it, hand it a `MessagePort`, and receive the issues back. A page gets that handle
by opening the app (`window.open`), or by opening a popup and then navigating its own tab to the app.
`Cross-Origin-Opener-Policy: same-origin` makes the browser cut those handles. It has to be a response
header; a `<meta>` tag doesn't work. Both attacks, and the fix, are reproduced in
`spikes/connection-allowlist/opener.mjs` and `openee.mjs`.

The app is static files on S3 behind CloudFront, so CloudFront has to send the header. Our Express
server only serves the auth API and `/report-frame`.

## What the action does today

Its only headers option is `aws_site_cdn_response_headers_policy_id`: the ID of a CloudFront response
headers policy that **already exists**. Its Terraform (`terraform_code/cloudfront.tf`) splits the
comma-separated list and uses only the first ID, because a cache behavior takes one policy. So someone
has to create the policy by hand and paste its ID into a variable.

## Proposed change to the action

A new input that lists headers; the action creates and manages the policy itself.

```yaml
# action.yaml
aws_site_cdn_response_headers:
  description: >-
    JSON object of custom response headers for the CDN, e.g. {"Cross-Origin-Opener-Policy":"same-origin"}.
    Creates and manages a response headers policy. Can't be combined with
    aws_site_cdn_response_headers_policy_id.
  required: false
```

```hcl
# terraform_code/cloudfront.tf
locals {
  cdn_custom_headers = jsondecode(var.aws_site_cdn_response_headers != "" ? var.aws_site_cdn_response_headers : "{}")
}

resource "aws_cloudfront_response_headers_policy" "custom" {
  count = length(local.cdn_custom_headers) > 0 ? 1 : 0
  name  = "${var.aws_resource_identifier}-headers" # policy names are unique per account

  custom_headers_config {
    dynamic "items" {
      for_each = local.cdn_custom_headers
      content {
        header   = items.key
        value    = items.value
        override = true
      }
    }
  }
}

# in both aws_cloudfront_distribution resources' default_cache_behavior:
response_headers_policy_id = (
  length(aws_cloudfront_response_headers_policy.custom) > 0 ? aws_cloudfront_response_headers_policy.custom[0].id :
  length(local.aws_site_cdn_response_headers_policy_id) > 0 ? local.aws_site_cdn_response_headers_policy_id[0] : null
)
```

Also needed in the action:

- Pass the input through as an environment variable (`AWS_SITE_CDN_RESPONSE_HEADERS`), like the other
  inputs, and add the Terraform variable.
- Fail with a clear message if both inputs are set: one cache behavior can't use two policies.
- README: document the input. The IAM list already grants `cloudfront:*`, which covers creating
  policies.
- Cut a release. `tf_action: destroy` removes the policy with the distribution.

## What changes in this repo afterwards

- `deploy-staging.yaml` and `deploy-prod.yaml`: bump the action version and add
  `aws_site_cdn_response_headers: '{"Cross-Origin-Opener-Policy":"same-origin"}'`.
- Vite dev and preview servers send the same header, so local behavior matches.
- `mountReport` refuses custom reports unless the app is the top-level page and a same-origin `HEAD`
  request for its own URL returns `Cross-Origin-Opener-Policy: same-origin`. Until the release is
  deployed, production refuses custom reports rather than running them unprotected.
- Sandbox tests for both attacks, each with a control that must leak.

## Open questions

- **Connect plugin:** there the app is a frame inside Jira's page, and Jira sends no COOP, so the hole
  can't be closed from our side. Proposed: refuse custom reports there for now.
- **`statusreports.bitovi.com` goes through Cloudflare** in front of CloudFront. Check that Cloudflare
  passes the header through (it normally does).
