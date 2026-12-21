#!/usr/bin/env bash
# One-time Google Cloud setup for Heritage Immerse.
#   ./earth-studio/setup-gcp.sh <project-id> <bucket-name> [region]
# Requires the gcloud CLI, logged in with: gcloud auth login
set -euo pipefail

PROJECT="${1:?usage: setup-gcp.sh <project-id> <bucket-name> [region]}"
BUCKET="${2:?usage: setup-gcp.sh <project-id> <bucket-name> [region]}"
REGION="${3:-us-central1}"
HERE="$(cd "$(dirname "$0")" && pwd)"

gcloud config set project "$PROJECT"

echo "› Enabling APIs (Maps JS, Map Tiles/3D, Street View, Vertex AI, Cloud Run, Cloud Build, Storage)…"
gcloud services enable \
  maps-backend.googleapis.com \
  tile.googleapis.com \
  street-view-image-backend.googleapis.com \
  aiplatform.googleapis.com \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  artifactregistry.googleapis.com \
  storage.googleapis.com

echo "› Creating media bucket gs://$BUCKET …"
gcloud storage buckets create "gs://$BUCKET" --location="$REGION" --uniform-bucket-level-access || true

echo "› Making flyovers publicly readable…"
gcloud storage buckets add-iam-policy-binding "gs://$BUCKET" \
  --member=allUsers --role=roles/storage.objectViewer

echo "› Applying CORS so the web app can stream video…"
gcloud storage buckets update "gs://$BUCKET" --cors-file="$HERE/cors.json"

echo "› Granting the Cloud Run runtime service account access to Vertex AI…"
PROJECT_NUMBER="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')"
gcloud projects add-iam-policy-binding "$PROJECT" \
  --member="serviceAccount:${PROJECT_NUMBER}-compute@developer.gserviceaccount.com" \
  --role=roles/aiplatform.user --condition=None >/dev/null

cat <<EOF

✓ Done.
Next:
  1. Create a browser API key: Cloud Console › Google Maps Platform › Keys & Credentials.
     Restrict it to HTTP referrers (localhost:8080/*, *.lovable.app/*, your domain) and to
     Maps JavaScript API, Map Tiles API, Street View Static API.
  2. Set VITE_MEDIA_BASE_URL=https://storage.googleapis.com/$BUCKET
  3. Deploy the guide:  cd server && npm run deploy -- --project $PROJECT \\
       --set-env-vars GOOGLE_CLOUD_PROJECT=$PROJECT,GOOGLE_CLOUD_LOCATION=$REGION,ALLOWED_ORIGINS="https://*.lovable.app,http://localhost:8080"
EOF
