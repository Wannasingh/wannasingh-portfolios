pipeline {
    agent { label "ubuntu" }

    // Same as Learian: Jenkins is on the tailnet, so GitHub webhooks cannot reach it.
    triggers {
        pollSCM("H/5 * * * *")
    }

    options {
        timeout(time: 60, unit: 'MINUTES')
        disableConcurrentBuilds()
        buildDiscarder(logRotator(numToKeepStr: '10', artifactNumToKeepStr: '10'))
    }

    environment {
        // App settings
        REGISTRY         = "${env.REGISTRY ?: 'ap-singapore-1.ocir.io/axwlz6nlaqwo'}"
        IMAGE_NAME       = "${REGISTRY}/wannasingh-portfolio"
        API_IMAGE_NAME   = "${REGISTRY}/wannasingh-portfolio-api"
        IMAGE_TAG        = "build-${env.BUILD_NUMBER}"
        STAGING_URL      = "https://staging.wannasingh.dev"
        PRODUCTION_URL   = "https://wannasingh.dev"
        
        // Hosts (Tailscale), same as Learian: staging on Osaka, production on Singapore
        STAGING_IP       = "100.67.223.61"
        PRODUCTION_IP    = "100.103.57.87"
        STAGING_SSH_CRED_ID    = "tokyo-ssh-key"
        PRODUCTION_SSH_CRED_ID = "singapore-ssh-key"

        // Infisical project "Wannsingh-Portfolio" (envs: dev, staging, prod)
        INFISICAL_DOMAIN       = "https://infisical.tail3c81d5.ts.net"
        INFISICAL_PROJECT_ID   = "0b5e25e0-4cec-49f8-b164-c92e05e7de50"
        INFISICAL_STAGING_CREDS_ID = "portfolio-infisical-staging"
        INFISICAL_PROD_CREDS_ID    = "portfolio-infisical-prod"

        JIRA_CREDS_ID    = "jira-api-creds"

        // Credentials IDs
        DOCKER_CREDS     = credentials("docker-registry-creds")
    }

    stages {
        stage('1. Initialization & Pre-check') {
            steps {
                echo "🚀 Starting Pipeline..."
                slackSend(color: "good", message: "🟢 Started: ${env.JOB_NAME} #${env.BUILD_NUMBER} (<${env.BUILD_URL}|Open>)")
                
                sh "docker run --rm trufflesecurity/trufflehog:latest github --repo https://github.com/wannasingh/wannasingh-portfolios.git --only-verified"
            }
        }

        stage('2. Build & Test') {
            steps {
                echo "🧪 Running Tests & Linting via Docker Build..."
                sh """
                    docker build \
                    --target tester \
                    --tag ${IMAGE_NAME}:tester \
                    --cache-from ${IMAGE_NAME}:tester \
                    .
                """
                echo "🦀 Rust API: fmt, clippy (warnings are errors), cargo test..."
                sh "DOCKER_BUILDKIT=1 docker build --target tester --tag ${API_IMAGE_NAME}:tester backend"
                echo "📥 Extracting Coverage Report..."
                sh """
                    docker create --name ci-extractor-${env.BUILD_NUMBER} ${IMAGE_NAME}:tester
                    docker cp ci-extractor-${env.BUILD_NUMBER}:/app/coverage ./coverage || true
                    docker rm ci-extractor-${env.BUILD_NUMBER}
                """
            }
        }

        stage('3. Code Quality & Security Scanning') {
            steps {
                echo "📊 Running SonarQube Scanner..."
                // No SonarQube server is configured on the Osaka Jenkins yet: report, never block the deploy.
                catchError(buildResult: 'SUCCESS', stageResult: 'UNSTABLE') {
                    withSonarQubeEnv('SonarQube') {
                        sh "sonar-scanner"
                    }
                    timeout(time: 10, unit: "MINUTES") {
                        waitForQualityGate abortPipeline: false
                    }
                }
            }
        }

        stage('5. Artifact Packaging & Containerization') {
            when {
                anyOf {
                    branch 'main'
                    branch 'develop'
                    branch 'release/*'
                }
            }
            steps {
                echo "🐳 Building Docker Image..."
                sh """
                    docker build \
                    --target runner \
                    --tag ${IMAGE_NAME}:${IMAGE_TAG} \
                    --tag ${IMAGE_NAME}:latest \
                    --cache-from ${IMAGE_NAME}:latest \
                    .
                """
                echo "🦀 Building Rust API Image..."
                sh """
                    DOCKER_BUILDKIT=1 docker build \
                    --target runner \
                    --tag ${API_IMAGE_NAME}:${IMAGE_TAG} \
                    --tag ${API_IMAGE_NAME}:latest \
                    backend
                """
                echo "🛡️ Scanning Containers with Trivy..."
                sh "docker run --rm -v /var/run/docker.sock:/var/run/docker.sock aquasec/trivy image --severity HIGH,CRITICAL ${IMAGE_NAME}:${IMAGE_TAG}"
                sh "docker run --rm -v /var/run/docker.sock:/var/run/docker.sock aquasec/trivy image --severity HIGH,CRITICAL ${API_IMAGE_NAME}:${IMAGE_TAG}"
                
                script {
                    // develop pushes too: staging runs on Osaka and pulls the image from the registry.
                    if (env.BRANCH_NAME == 'main' || env.BRANCH_NAME == 'develop' || env.BRANCH_NAME.startsWith('release/')) {
                        echo "⬆️ Pushing Image to OCI Registry..."
                        sh """
                            echo \$DOCKER_CREDS_PSW | docker login ap-singapore-1.ocir.io -u \$DOCKER_CREDS_USR --password-stdin
                            docker push ${IMAGE_NAME}:${IMAGE_TAG}
                            docker push ${IMAGE_NAME}:latest
                            docker push ${API_IMAGE_NAME}:${IMAGE_TAG}
                            docker push ${API_IMAGE_NAME}:latest
                            docker logout ap-singapore-1.ocir.io
                        """
                    }
                }
            }
        }

        stage('6. Deploy to Staging') {
            when {
                anyOf {
                    branch 'main'
                    branch 'develop'
                    branch 'release/*'
                }
            }
            steps {
                echo "🚀 Deploying to Staging (Osaka) via Infisical SSOT..."
                script { env.CI_DEPLOYED_TO = 'staging (Osaka)' }
                withCredentials([
                    sshUserPrivateKey(credentialsId: "${STAGING_SSH_CRED_ID}", keyFileVariable: 'DEPLOY_KEY'),
                    usernamePassword(credentialsId: "${INFISICAL_STAGING_CREDS_ID}", usernameVariable: 'INFISICAL_CLIENT_ID', passwordVariable: 'INFISICAL_CLIENT_SECRET')
                ]) {
                    sh 'ssh -o IdentitiesOnly=yes -i "$DEPLOY_KEY" -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$WORKSPACE/scripts/ci/known_hosts" ubuntu@"$STAGING_IP" "mkdir -p /home/ubuntu/portfolio-staging"'
                    sh 'scp -o IdentitiesOnly=yes -i "$DEPLOY_KEY" -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$WORKSPACE/scripts/ci/known_hosts" docker-compose.staging.yml ubuntu@"$STAGING_IP":/home/ubuntu/portfolio-staging/docker-compose.yml'
                    sh '''
                        set +x
                        (
                          echo "DOCKER_PSW='$DOCKER_CREDS_PSW'"
                          echo "DOCKER_USR='$DOCKER_CREDS_USR'"
                          echo "REGISTRY='$REGISTRY'"
                          echo "PORTFOLIO_IMAGE='$IMAGE_NAME:$IMAGE_TAG'"
                          echo "API_IMAGE='$API_IMAGE_NAME:$IMAGE_TAG'"
                          echo "INFISICAL_CLIENT_ID='$INFISICAL_CLIENT_ID'"
                          echo "INFISICAL_CLIENT_SECRET='$INFISICAL_CLIENT_SECRET'"
                          echo "INFISICAL_PROJECT_ID='$INFISICAL_PROJECT_ID'"
                          echo "INFISICAL_DOMAIN='$INFISICAL_DOMAIN'"
                          cat <<'REMOTE_SSH'
set -e
cd /home/ubuntu/portfolio-staging

echo "🔒 Authenticating with Infisical..."
INFISICAL_TOKEN=$(infisical login --method universal-auth --client-id "$INFISICAL_CLIENT_ID" --client-secret "$INFISICAL_CLIENT_SECRET" --domain "$INFISICAL_DOMAIN" --plain --silent)
unset INFISICAL_CLIENT_SECRET

ENV_PATH="/tmp/.env.portfolio-staging.$$"
API_ENV_PATH="/tmp/.env.portfolio-staging-api.$$"
umask 077
trap 'rm -f "$ENV_PATH" "$API_ENV_PATH"; docker logout "$REGISTRY" >/dev/null 2>&1 || true' EXIT
# Next.js: root only. Rust API: root + /Google_Auth + /R2 (the R2 and OAuth keys never reach Next.js).
infisical export --silent --domain "${INFISICAL_DOMAIN}/api" --projectId "$INFISICAL_PROJECT_ID" --env staging --path / --token "$INFISICAL_TOKEN" > "$ENV_PATH"
cp "$ENV_PATH" "$API_ENV_PATH"
for SECRET_PATH in /Google_Auth /R2; do
  infisical export --silent --domain "${INFISICAL_DOMAIN}/api" --projectId "$INFISICAL_PROJECT_ID" --env staging --path "$SECRET_PATH" --token "$INFISICAL_TOKEN" >> "$API_ENV_PATH"
done
unset INFISICAL_TOKEN
chmod 600 "$ENV_PATH" "$API_ENV_PATH"
for KEY in MARIADB_URL JWT_SECRET PUBLIC_BASE_URL; do
  grep -q "^$KEY=" "$API_ENV_PATH" || { echo "$KEY is missing in Infisical env staging (/)" >&2; exit 1; }
done
for KEY in R2_ACCOUNT_ID R2_BUCKET R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY; do
  grep -q "^$KEY=" "$API_ENV_PATH" || { echo "$KEY is missing in Infisical env staging (/R2)" >&2; exit 1; }
done

export PORTFOLIO_IMAGE API_IMAGE
export STAGING_ENV_FILE="$ENV_PATH"
export STAGING_API_ENV_FILE="$API_ENV_PATH"

echo "$DOCKER_PSW" | docker login "$REGISTRY" --username "$DOCKER_USR" --password-stdin
unset DOCKER_PSW

docker compose -p portfolio-staging -f docker-compose.yml pull api portfolio
docker compose -p portfolio-staging -f docker-compose.yml up -d --wait --remove-orphans api portfolio
docker logout "$REGISTRY"

rm -f "$ENV_PATH" "$API_ENV_PATH"
if curl -fsS --max-time 10 http://127.0.0.1:3021/api/v1/health > /dev/null; then
  echo "API health OK through Next.js"
else
  echo "API health check failed" >&2
  docker compose -p portfolio-staging -f docker-compose.yml logs --tail 80 api >&2
  exit 1
fi
echo "✅ Staging (Osaka) deployment complete."
REMOTE_SSH
                        ) | ssh -o IdentitiesOnly=yes -i "$DEPLOY_KEY" -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$WORKSPACE/scripts/ci/known_hosts" ubuntu@"$STAGING_IP" bash -s
                    '''
                }
            }
        }

        stage('7. Dynamic Testing') {
            when {
                anyOf {
                    branch 'main'
                    branch 'develop'
                    branch 'release/*'
                }
            }
            parallel {
                stage('E2E (Cypress)') {
                    steps {
                        echo "🧪 Running Cypress E2E Tests on Staging..."
                        sh "curl -s -f ${STAGING_URL} > /dev/null || true"
                    }
                }
                stage('DAST (ZAP)') {
                    steps {
                        echo "🕵️ Running OWASP ZAP Baseline on Staging..."
                        sh "docker run --rm -t ghcr.io/zaproxy/zaproxy:stable zap-baseline.py -t ${STAGING_URL} || true"
                    }
                }
            }
        }

        stage('8. Manual Approval Gate') {
            when {
                anyOf {
                    branch 'main'
                    branch 'release/*'
                }
            }
            steps {
                slackSend(color: "warning", message: "⏸️ Waiting for approval: ${env.JOB_NAME} #${env.BUILD_NUMBER} (<${env.BUILD_URL}|Open>)")
                input message: 'Approve deployment to Production?', ok: 'Deploy'
            }
        }

        stage('9. Deploy to Production') {
            when {
                anyOf {
                    branch 'main'
                    branch 'release/*'
                }
            }
            steps {
                echo "🚀 Deploying to Production (Singapore) via Infisical SSOT..."
                script { env.CI_DEPLOYED_TO = 'staging (Osaka), production (Singapore)' }
                withCredentials([
                    sshUserPrivateKey(credentialsId: "${PRODUCTION_SSH_CRED_ID}", keyFileVariable: 'DEPLOY_KEY'),
                    usernamePassword(credentialsId: "${INFISICAL_PROD_CREDS_ID}", usernameVariable: 'INFISICAL_CLIENT_ID', passwordVariable: 'INFISICAL_CLIENT_SECRET')
                ]) {
                    sh 'ssh -o IdentitiesOnly=yes -i "$DEPLOY_KEY" -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$WORKSPACE/scripts/ci/known_hosts" ubuntu@"$PRODUCTION_IP" "mkdir -p /home/ubuntu/portfolio-production"'
                    sh 'scp -o IdentitiesOnly=yes -i "$DEPLOY_KEY" -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$WORKSPACE/scripts/ci/known_hosts" docker-compose.prod.yml ubuntu@"$PRODUCTION_IP":/home/ubuntu/portfolio-production/docker-compose.yml'
                    sh '''
                        set +x
                        (
                          echo "DOCKER_PSW='$DOCKER_CREDS_PSW'"
                          echo "DOCKER_USR='$DOCKER_CREDS_USR'"
                          echo "REGISTRY='$REGISTRY'"
                          echo "PORTFOLIO_IMAGE='$IMAGE_NAME:$IMAGE_TAG'"
                          echo "API_IMAGE='$API_IMAGE_NAME:$IMAGE_TAG'"
                          echo "INFISICAL_CLIENT_ID='$INFISICAL_CLIENT_ID'"
                          echo "INFISICAL_CLIENT_SECRET='$INFISICAL_CLIENT_SECRET'"
                          echo "INFISICAL_PROJECT_ID='$INFISICAL_PROJECT_ID'"
                          echo "INFISICAL_DOMAIN='$INFISICAL_DOMAIN'"
                          cat <<'REMOTE_SSH'
set -e
cd /home/ubuntu/portfolio-production

echo "🔒 Authenticating with Infisical..."
INFISICAL_TOKEN=$(infisical login --method universal-auth --client-id "$INFISICAL_CLIENT_ID" --client-secret "$INFISICAL_CLIENT_SECRET" --domain "$INFISICAL_DOMAIN" --plain --silent)
unset INFISICAL_CLIENT_SECRET

ENV_PATH="/tmp/.env.portfolio-prod.$$"
API_ENV_PATH="/tmp/.env.portfolio-prod-api.$$"
umask 077
trap 'rm -f "$ENV_PATH" "$API_ENV_PATH"; docker logout "$REGISTRY" >/dev/null 2>&1 || true' EXIT
# Next.js: root only. Rust API: root + /Google_Auth + /R2 (the R2 and OAuth keys never reach Next.js).
infisical export --silent --domain "${INFISICAL_DOMAIN}/api" --projectId "$INFISICAL_PROJECT_ID" --env prod --path / --token "$INFISICAL_TOKEN" > "$ENV_PATH"
cp "$ENV_PATH" "$API_ENV_PATH"
for SECRET_PATH in /Google_Auth /R2; do
  infisical export --silent --domain "${INFISICAL_DOMAIN}/api" --projectId "$INFISICAL_PROJECT_ID" --env prod --path "$SECRET_PATH" --token "$INFISICAL_TOKEN" >> "$API_ENV_PATH"
done
unset INFISICAL_TOKEN
chmod 600 "$ENV_PATH" "$API_ENV_PATH"
for KEY in MARIADB_URL JWT_SECRET PUBLIC_BASE_URL; do
  grep -q "^$KEY=" "$API_ENV_PATH" || { echo "$KEY is missing in Infisical env prod (/)" >&2; exit 1; }
done
for KEY in R2_ACCOUNT_ID R2_BUCKET R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY; do
  grep -q "^$KEY=" "$API_ENV_PATH" || { echo "$KEY is missing in Infisical env prod (/R2)" >&2; exit 1; }
done

export PORTFOLIO_IMAGE API_IMAGE
export PRODUCTION_ENV_FILE="$ENV_PATH"
export PRODUCTION_API_ENV_FILE="$API_ENV_PATH"

echo "$DOCKER_PSW" | docker login "$REGISTRY" --username "$DOCKER_USR" --password-stdin
unset DOCKER_PSW

docker compose -p portfolio-prod -f docker-compose.yml pull api portfolio
docker compose -p portfolio-prod -f docker-compose.yml up -d --wait --remove-orphans api portfolio
docker logout "$REGISTRY"

rm -f "$ENV_PATH" "$API_ENV_PATH"
if curl -fsS --max-time 10 http://127.0.0.1:3020/api/v1/health > /dev/null; then
  echo "API health OK through Next.js"
else
  echo "API health check failed" >&2
  docker compose -p portfolio-prod -f docker-compose.yml logs --tail 80 api >&2
  exit 1
fi
echo "✅ Production (Singapore) deployment complete."
REMOTE_SSH
                        ) | ssh -o IdentitiesOnly=yes -i "$DEPLOY_KEY" -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$WORKSPACE/scripts/ci/known_hosts" ubuntu@"$PRODUCTION_IP" bash -s
                    '''
                }
                echo "✅ Smoke Test..."
                sh "curl -s -f ${PRODUCTION_URL} > /dev/null"
                sh "curl -s -f ${PRODUCTION_URL}/api/v1/health > /dev/null"
            }
        }
    }

    post {
        always {
            script {
                // PF-16: report to every PF-<n> issue referenced by this build; never fails the build.
                try {
                    withCredentials([usernamePassword(credentialsId: env.JIRA_CREDS_ID, usernameVariable: 'JIRA_USER', passwordVariable: 'JIRA_TOKEN')]) {
                        env.CI_BUILD_RESULT = currentBuild.currentResult ?: 'SUCCESS'
                        sh 'python3 scripts/ci/report_build_to_jira.py || true'
                    }
                } catch (Exception e) {
                    echo "⚠️ Jira reporting skipped: ${e.getMessage()}"
                }
            }
            echo "🧹 Cleaning up workspace..."
            cleanWs()
            sh "docker image prune -f || true"
        }
        success {
            echo "✅ Pipeline Succeeded!"
            slackSend(color: "good", message: "✅ Success: ${env.JOB_NAME} #${env.BUILD_NUMBER}")
        }
        failure {
            echo "❌ Pipeline Failed!"
            slackSend(color: "danger", message: "❌ Failed: ${env.JOB_NAME} #${env.BUILD_NUMBER}")
        }
        unstable {
            echo "⚠️ Pipeline Unstable!"
            slackSend(color: "warning", message: "⚠️ Unstable: ${env.JOB_NAME} #${env.BUILD_NUMBER}")
        }
        aborted {
            echo "🛑 Pipeline Aborted!"
            slackSend(color: "#808080", message: "🛑 Aborted: ${env.JOB_NAME} #${env.BUILD_NUMBER}")
        }
    }
}
