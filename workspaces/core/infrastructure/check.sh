#!/bin/sh
set -eu

cd "$(dirname "$0")/.."
infrastructure_check=$(mktemp -d "${TMPDIR:-/tmp}/mechane-infrastructure-check.XXXXXX")
trap 'rm -rf "$infrastructure_check"' EXIT HUP INT TERM

published_provider=
if [ "$#" -eq 2 ] && [ "$1" = "--published-provider" ]; then
  published_provider=1
  shift
fi
if [ "$#" -gt 1 ]; then
  echo 'Expected at most one extracted installation module path.' >&2
  exit 2
fi

tofu fmt -check -recursive infrastructure/modules infrastructure/examples
shellcheck infrastructure/check.sh infrastructure/examples/cloudflare/setup-provider.sh

provider_version=$(node --input-type=module -e 'import release from "./infrastructure/provider/release.json" with { type: "json" }; process.stdout.write(release.version)')
if [ "$#" -eq 0 ]; then
  node packages/node/distribution/src/main.ts preview-module "$infrastructure_check/module"
else
  mkdir "$infrastructure_check/module"
  cp -R "$1/." "$infrastructure_check/module"
fi
node packages/node/distribution/testing/shipped-formats.ts "$infrastructure_check/module/installation.json"
if [ -n "$published_provider" ] && (
  source_directory=$(pwd)
  cd "$infrastructure_check/module" &&
    sh "$source_directory/infrastructure/examples/cloudflare/setup-provider.sh" "$provider_version"
); then
  printf 'Using signed published Mechane provider.\n'
  export TF_CLI_CONFIG_FILE="$infrastructure_check/module/.mechane/tofurc"
else
  if [ -n "$published_provider" ]; then
    printf 'Signed provider setup failed; verifying the provider from source.\n'
  fi
  provider_platform=$(go env GOOS)_$(go env GOARCH)
  provider_path="$infrastructure_check/providers/registry.opentofu.org/mechane-ai/mechane/$provider_version/$provider_platform"
  mkdir -p "$provider_path"

  (
    cd infrastructure/provider
    unformatted=$(gofmt -l .)
    if [ -n "$unformatted" ]; then
      printf '%s\n' "$unformatted" >&2
      exit 1
    fi
    export CGO_ENABLED=0
    go test -mod=readonly -trimpath -buildvcs=false ./...
    go build -mod=readonly -trimpath -buildvcs=false -o "$provider_path/terraform-provider-mechane_v$provider_version" .
  )

  cat > "$infrastructure_check/tofurc" <<EOF
  provider_installation {
    filesystem_mirror {
      path = "$infrastructure_check/providers"
      include = ["registry.opentofu.org/mechane-ai/mechane"]
    }
    direct {
      exclude = ["registry.opentofu.org/mechane-ai/mechane"]
    }
  }
EOF
  export TF_CLI_CONFIG_FILE="$infrastructure_check/tofurc"
fi
tofu -chdir="$infrastructure_check/module" init -backend=false -input=false
tofu -chdir="$infrastructure_check/module" validate

mkdir "$infrastructure_check/configuration"
cp infrastructure/modules/cloudflare/variables.tf "$infrastructure_check/configuration/main.tf"
cat > "$infrastructure_check/configuration/configuration.tftest.hcl" <<'EOF'
variables {
  account_id = "example-account"
  domain = {
    hostname = "agents.example.com"
    zone_id  = "example-zone"
  }
  secrets = {
    store_id = "example-store"
    bindings = { MECHANE_SANDBOX_SERVICE_KEY = "example-sandbox" }
  }
  qualification = {
    path   = "qualification.json"
    sha256 = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
  }
}

run "application_configuration" {
  command = plan
  variables {
    settings = { MECHANE_MAX_MACHINES = "3" }
  }
}

run "inline_credential" {
  command = plan
  variables {
    settings = { MECHANE_DATABASE_URL = "fixture-value" }
  }
  expect_failures = [var.settings]
}

run "migration_credential_binding" {
  command = plan
  variables {
    secrets = {
      store_id = "example-store"
      bindings = {
        MECHANE_SANDBOX_SERVICE_KEY   = "example-sandbox"
        MECHANE_MIGRATION_DATABASE_URL = "example-migrator"
      }
    }
  }
  expect_failures = [var.secrets]
}

run "tensorlake_sandbox_provider" {
  command = plan
  variables {
    sandboxes = {
      provider = "tensorlake"
      image    = "ghcr.io/mechane-ai/worker-agent:latest"
    }
    secrets = {
      store_id = "example-store"
      bindings = {
        MECHANE_SANDBOX_SERVICE_KEY = "example-sandbox"
        MECHANE_TENSORLAKE_API_KEY  = "example-tensorlake"
      }
    }
  }
}

run "modal_sandbox_provider" {
  command = plan
  variables {
    sandboxes = {
      provider         = "modal"
      modal_bridge_url = "https://modal-bridge.example.com"
    }
    secrets = {
      store_id = "example-store"
      bindings = {
        MECHANE_SANDBOX_SERVICE_KEY = "example-sandbox"
        MECHANE_MODAL_BRIDGE_TOKEN  = "example-modal"
      }
    }
  }
}

run "external_only_sandbox_provider" {
  command = plan
  variables {
    sandboxes = {
      provider = "none"
    }
    secrets = {
      store_id = "example-store"
      bindings = {}
    }
  }
}

run "invalid_sandbox_provider" {
  command = plan
  variables {
    sandboxes = {
      provider = "unknown"
    }
  }
  expect_failures = [var.sandboxes]
}
EOF
tofu -chdir="$infrastructure_check/configuration" init -backend=false -input=false
tofu -chdir="$infrastructure_check/configuration" test -no-color
