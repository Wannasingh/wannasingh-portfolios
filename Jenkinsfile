// PF-26 secure pipeline. Rules:
//  * Credentials exist only inside the withCredentials block of the step that needs them;
//    every `sh` that sees one is single-quoted (no Groovy interpolation) and runs with `set +x`.
//  * Secrets never travel as command-line arguments (visible in `ps`): Infisical reads them from
//    the environment, docker login uses --password-stdin, and values reach the hosts base64-
//    wrapped inside the script on ssh stdin, so no value can break out of its quotes.
//  * Every third-party image is pinned by digest; every scanner can fail the build.
//  * E2E, load and DAST run against a throwaway stack (internal network, random passwords, tmpfs
//    database) built from the exact images that ship. Nothing touches staging data.

// Same Slack channel and bot token as Learian; a notification must never fail a build.
def notify(String color, String message) {
    try {
        slackSend(channel: '#learian-deployments', tokenCredentialId: 'slack-bot-token', color: color,
                  message: "*Portfolio* ${message}\n• *Branch:* `${env.BRANCH_NAME}`")
    } catch (Exception e) {
        echo "Slack notification skipped: ${e.getMessage()}"
    }
}

def deployTo(Map t) {
    withCredentials([
        sshUserPrivateKey(credentialsId: t.sshCred, keyFileVariable: 'DEPLOY_KEY'),
        usernamePassword(credentialsId: t.infisicalCred, usernameVariable: 'IFS_CLIENT_ID', passwordVariable: 'IFS_CLIENT_SECRET'),
        usernamePassword(credentialsId: 'docker-registry-creds', usernameVariable: 'REG_USR', passwordVariable: 'REG_PSW'),
    ]) {
        withEnv([
            "T_HOST=${t.host}", "T_ENV=${t.env}", "T_DIR=${t.dir}", "T_PROJECT=${t.project}",
            "T_PORT=${t.port}", "T_COMPOSE=${t.compose}",
        ]) {
            sh '''
                set +x
                set -eu
                ssh_() { ssh -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes \
                    -o UserKnownHostsFile="$WORKSPACE/scripts/ci/known_hosts" -i "$DEPLOY_KEY" "$@"; }
                ssh_ "ubuntu@$T_HOST" "mkdir -p $T_DIR"
                scp -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes \
                    -o UserKnownHostsFile="$WORKSPACE/scripts/ci/known_hosts" -i "$DEPLOY_KEY" \
                    "$T_COMPOSE" "ubuntu@$T_HOST:$T_DIR/docker-compose.yml"
                b64() { printf '%s' "$1" | base64 | tr -d '\\n'; }
                put() { printf 'export %s="$(printf %%s %s | base64 -d)"\\n' "$1" "$(b64 "$2")"; }
                {
                    put TARGET_ENV "$T_ENV"
                    put DEPLOY_DIR "$T_DIR"
                    put COMPOSE_PROJECT "$T_PROJECT"
                    put WEB_PORT "$T_PORT"
                    put PORTFOLIO_IMAGE "$WEB_IMAGE_NAME:$IMAGE_TAG"
                    put API_IMAGE "$API_IMAGE_NAME:$IMAGE_TAG"
                    put REGISTRY "$REGISTRY_HOST"
                    put DOCKER_USR "$REG_USR"
                    put DOCKER_PSW "$REG_PSW"
                    put INFISICAL_DOMAIN "$INFISICAL_DOMAIN"
                    put INFISICAL_PROJECT_ID "$INFISICAL_PROJECT_ID"
                    put INFISICAL_UNIVERSAL_AUTH_CLIENT_ID "$IFS_CLIENT_ID"
                    put INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET "$IFS_CLIENT_SECRET"
                    cat scripts/ci/remote-deploy.sh
                } | ssh_ "ubuntu@$T_HOST" bash -s
            '''
        }
    }
}

pipeline {
    agent { label 'ubuntu' }

    // Builds start from the GitHub webhook (PF-34); polling is the fallback if a delivery is lost.
    triggers { pollSCM('H/5 * * * *') }

    options {
        timeout(time: 120, unit: 'MINUTES')
        disableConcurrentBuilds()
        buildDiscarder(logRotator(numToKeepStr: '10', artifactNumToKeepStr: '10'))
    }

    environment {
        // Fixed here on purpose: a job parameter or agent variable cannot redirect the push.
        REGISTRY_HOST    = 'ap-singapore-1.ocir.io'
        WEB_IMAGE_NAME   = 'ap-singapore-1.ocir.io/axwlz6nlaqwo/wannasingh-portfolio'
        API_IMAGE_NAME   = 'ap-singapore-1.ocir.io/axwlz6nlaqwo/wannasingh-portfolio-api'
        IMAGE_TAG        = "build-${env.BUILD_NUMBER}"
        CI_ID            = "pf-ci-${env.BUILD_NUMBER}"
        STAGING_URL      = 'https://staging.wannasingh.dev'
        PRODUCTION_URL   = 'https://wannasingh.dev'

        // Hosts (Tailscale), same as Learian: staging on Osaka, production on Singapore.
        STAGING_IP       = '100.67.223.61'
        PRODUCTION_IP    = '100.103.57.87'

        // Infisical project "Wannsingh-Portfolio" (envs: dev, staging, prod)
        INFISICAL_DOMAIN     = 'https://infisical.tail3c81d5.ts.net'
        INFISICAL_PROJECT_ID = '0b5e25e0-4cec-49f8-b164-c92e05e7de50'
        JIRA_CREDS_ID        = 'jira-api-creds'

        // Pinned tools (tag for humans, digest for integrity).
        TRUFFLEHOG = 'trufflesecurity/trufflehog:3.101.0@sha256:690ced359cf0dbb746e191ec3e418e0624aeb7af919944128137ce5220e0bdbf'
        SHELLCHECK = 'koalaman/shellcheck-alpine:v0.12.0@sha256:6c27438a73fe4eefccc8ec6043f212f3fa13c29d7588abc24338ecd11c4245dd'
        TRIVY      = 'aquasec/trivy:0.77.0@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36'
        K6         = 'grafana/k6:1.8.3@sha256:2cd9cd09e4119340a122aaf06f30cf3009c19db23b87954909fba0d3eda58e08'
        ZAP        = 'zaproxy/zap-stable:2.17.1@sha256:d0fa70b1d435b883ed66ab97f8b50a5406dc75e9fbaeef80a8884293c8f9437c'
        DOCKER_BUILDKIT = '1'
        // PF-36: SonarQube on Osaka (Tailscale address); Node for SonarJS comes from this image.
        SONAR_HOST = 'http://100.67.223.61:9000'
        SONAR_NODE = 'node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202'
    }

    stages {
        stage('0. Credentials preflight') {
            steps {
                notify('good', "🟢 Started: ${env.JOB_NAME} #${env.BUILD_NUMBER} (<${env.BUILD_URL}|Open>)")
                // Every credential the pipeline uses, tested up front; only OK/FAIL and key names are printed.
                withCredentials([
                    usernamePassword(credentialsId: 'portfolio-infisical-staging', usernameVariable: 'IFS_STAGING_ID', passwordVariable: 'IFS_STAGING_SECRET'),
                    usernamePassword(credentialsId: 'portfolio-infisical-prod', usernameVariable: 'IFS_PROD_ID', passwordVariable: 'IFS_PROD_SECRET'),
                    usernamePassword(credentialsId: 'jira-api-creds', usernameVariable: 'JIRA_USER', passwordVariable: 'JIRA_TOKEN'),
                    usernamePassword(credentialsId: 'github-pat', usernameVariable: 'GITHUB_USER', passwordVariable: 'GITHUB_TOKEN'),
                    string(credentialsId: 'slack-bot-token', variable: 'SLACK_TOKEN'),
                ]) {
                    sh 'set +x; python3 scripts/ci/preflight.py'
                }
                withCredentials([usernamePassword(credentialsId: 'docker-registry-creds', usernameVariable: 'REG_USR', passwordVariable: 'REG_PSW')]) {
                    sh '''
                        set +x
                        set -eu
                        cfg="$(mktemp -d)"
                        trap 'rm -rf "$cfg"' EXIT
                        if printf '%s' "$REG_PSW" | DOCKER_CONFIG="$cfg" docker login "$REGISTRY_HOST" --username "$REG_USR" --password-stdin >/dev/null 2>&1; then
                            echo "[OK] docker-registry-creds: sign-in to $REGISTRY_HOST"
                        else
                            echo "[FAIL] docker-registry-creds: sign-in to $REGISTRY_HOST"; exit 1
                        fi
                    '''
                }
                withCredentials([
                    sshUserPrivateKey(credentialsId: 'tokyo-ssh-key', keyFileVariable: 'KEY_OSAKA'),
                    sshUserPrivateKey(credentialsId: 'singapore-ssh-key', keyFileVariable: 'KEY_SG'),
                ]) {
                    sh '''
                        set +x
                        set -eu
                        rc=0
                        check() {
                            if out="$(ssh -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=15 \
                                -o UserKnownHostsFile="$WORKSPACE/scripts/ci/known_hosts" -i "$2" "ubuntu@$3" \
                                'for t in docker infisical curl base64 mktemp; do command -v "$t" >/dev/null || echo "missing $t"; done; docker compose version >/dev/null 2>&1 || echo "missing docker compose"' 2>&1)"; then
                                if [ -z "$out" ]; then echo "[OK] $1: ssh to $3, deploy tools present"; else echo "[FAIL] $1: $out"; rc=1; fi
                            else
                                echo "[FAIL] $1: ssh to $3 refused"; rc=1
                            fi
                        }
                        check tokyo-ssh-key "$KEY_OSAKA" "$STAGING_IP"
                        check singapore-ssh-key "$KEY_SG" "$PRODUCTION_IP"
                        exit $rc
                    '''
                }
            }
        }

        stage('1. Secret scan') {
            steps {
                // Whole git history of this checkout; fails on verified and unverifiable secrets.
                // GCPApplicationDefaultCredentials is excluded: the project never uses GCP ADC, and
                // the detector matches the fake OAuth client JSON in config.rs's unit tests.
                sh '''
                    set -eu
                    docker rm -f "$CI_ID-secrets" >/dev/null 2>&1 || true
                    docker create --name "$CI_ID-secrets" "$TRUFFLEHOG" git file:///repo \
                        --results=verified,unknown --exclude-detectors=GCPApplicationDefaultCredentials --fail --no-update >/dev/null
                    docker cp . "$CI_ID-secrets:/repo"
                    rc=0; docker start -a "$CI_ID-secrets" || rc=$?
                    docker rm -f "$CI_ID-secrets" >/dev/null
                    exit $rc
                '''
            }
        }

        stage('2. Pipeline scripts lint') {
            steps {
                sh '''
                    set -eu
                    for f in scripts/ci/*.sh; do
                        echo "shellcheck $f"
                        docker run --rm -i "$SHELLCHECK" shellcheck --severity=warning - < "$f"
                    done
                '''
            }
        }

        stage('3. Unit tests & dependency audit') {
            parallel {
                stage('Web: tsc, ESLint, Vitest, npm audit') {
                    steps {
                        sh 'docker build --target tester --tag "$WEB_IMAGE_NAME:tester-$IMAGE_TAG" .'
                        sh '''
                            docker create --name "$CI_ID-cov" "$WEB_IMAGE_NAME:tester-$IMAGE_TAG" >/dev/null
                            docker cp "$CI_ID-cov:/app/coverage" ./coverage || true
                            docker rm "$CI_ID-cov" >/dev/null
                        '''
                    }
                }
                stage('API: fmt, clippy, rstest, proptest, insta, cargo audit') {
                    steps {
                        sh 'docker build -f backend/Dockerfile --target tester --build-arg AUDIT_DATE="$(date +%F)" --tag "$API_IMAGE_NAME:tester-$IMAGE_TAG" .'
                    }
                }
            }
        }

        stage('4. SonarQube') {
            steps {
                // PF-36: the scanner in the Jenkins container (aarch64, bundled JRE) plus Node from a
                // pinned image (SonarJS needs it). Token from Infisical staging /CI_Sonar, only ever in
                // the scanner's environment. A failing quality gate marks the build UNSTABLE.
                catchError(buildResult: 'UNSTABLE', stageResult: 'UNSTABLE') {
                    sh '''
                        set -eu
                        mkdir -p .bin
                        docker rm -f "$CI_ID-node" >/dev/null 2>&1 || true
                        docker create --name "$CI_ID-node" "$SONAR_NODE" >/dev/null
                        docker cp "$CI_ID-node:/usr/local/bin/node" .bin/node
                        docker rm -f "$CI_ID-node" >/dev/null
                        .bin/node -v
                        # Vitest ran inside the tester image at /app: make its paths repository-relative.
                        if [ -f coverage/lcov.info ]; then sed -i 's#^SF:/app/#SF:#' coverage/lcov.info; fi
                    '''
                    withCredentials([usernamePassword(credentialsId: 'portfolio-infisical-staging',
                                     usernameVariable: 'INFISICAL_UNIVERSAL_AUTH_CLIENT_ID',
                                     passwordVariable: 'INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET')]) {
                        timeout(time: 15, unit: 'MINUTES') {
                            sh '''
                                set +x
                                python3 scripts/ci/sonar_scan.py \
                                    -Dsonar.host.url="$SONAR_HOST" \
                                    -Dsonar.projectVersion="$IMAGE_TAG" \
                                    -Dsonar.nodejs.executable="$WORKSPACE/.bin/node" \
                                    -Dsonar.qualitygate.wait=true -Dsonar.qualitygate.timeout=600
                            '''
                        }
                    }
                }
            }
        }

        stage('5. Build images') {
            steps {
                sh 'docker build --target runner --build-arg BACKEND_URL=http://api:8080 --tag "$WEB_IMAGE_NAME:$IMAGE_TAG" .'
                sh 'docker build -f backend/Dockerfile --target runner --tag "$API_IMAGE_NAME:$IMAGE_TAG" .'
            }
        }

        stage('6. Image scan (Trivy)') {
            steps {
                // Fixable HIGH/CRITICAL vulnerabilities and any secret baked into a layer fail the build.
                sh '''
                    set -eu
                    for image in "$WEB_IMAGE_NAME:$IMAGE_TAG" "$API_IMAGE_NAME:$IMAGE_TAG"; do
                        docker run --rm -v /var/run/docker.sock:/var/run/docker.sock "$TRIVY" image \
                            --scanners vuln,secret --severity HIGH,CRITICAL --ignore-unfixed \
                            --exit-code 1 --no-progress "$image"
                    done
                '''
            }
        }

        stage('7. Verify') {
            parallel {
                stage('Integration: testcontainers MariaDB') {
                    steps {
                        // testcontainers needs the Docker socket; the image holds only this commit's
                        // backend and migrations. Host network so it reaches the containers it starts.
                        sh 'docker build -f backend/Dockerfile --target integration --tag "$API_IMAGE_NAME:it-$IMAGE_TAG" .'
                        sh 'docker run --rm --network host -v /var/run/docker.sock:/var/run/docker.sock "$API_IMAGE_NAME:it-$IMAGE_TAG"'
                    }
                }
                stage('E2E (Playwright), load (k6), DAST (ZAP)') {
                    steps {
                        sh 'mkdir -p .ci && chmod 700 .ci'
                        sh 'bash scripts/ci/ci-stack.sh up "$CI_ID" "$WEB_IMAGE_NAME:$IMAGE_TAG" "$API_IMAGE_NAME:$IMAGE_TAG" .ci/e2e.env'
                        sh 'docker build --tag "$CI_ID-e2e" e2e'
                        sh '''
                            set -eu
                            docker create --name "$CI_ID-pw" --network "$CI_ID-net" --ipc=host \
                                --env-file .ci/e2e.env "$CI_ID-e2e" >/dev/null
                            rc=0; docker start -a "$CI_ID-pw" || rc=$?
                            docker cp "$CI_ID-pw:/e2e/results" ./e2e-results || true
                            docker rm -f "$CI_ID-pw" >/dev/null
                            exit $rc
                        '''
                        sh 'docker run --rm -i --network "$CI_ID-net" -e BASE_URL=http://portfolio:3000 "$K6" run --quiet - < load/blog.js'
                        sh '''
                            set -eu
                            docker create --name "$CI_ID-zap" --network "$CI_ID-net" "$ZAP" \
                                zap-baseline.py -t http://portfolio:3000 -c rules.tsv -I -r zap-report.html >/dev/null
                            # The image has no /zap/wrk: copying a folder creates it. World-writable so
                            # the image's zap user (uid 1000) can write the report into it.
                            wrk="$(mktemp -d)"; mkdir "$wrk/wrk"; cp zap/rules.tsv "$wrk/wrk/rules.tsv"
                            chmod 0777 "$wrk/wrk"; chmod 0644 "$wrk/wrk/rules.tsv"
                            docker cp "$wrk/wrk" "$CI_ID-zap:/zap/wrk"; rm -rf "$wrk"
                            rc=0; docker start -a "$CI_ID-zap" || rc=$?
                            docker cp "$CI_ID-zap:/zap/wrk/zap-report.html" ./zap-report.html || true
                            docker rm -f "$CI_ID-zap" >/dev/null
                            exit $rc
                        '''
                    }
                    // Jenkins runs post blocks as always → failure → cleanup, so the stack is
                    // torn down in cleanup: failure can still read the containers' logs.
                    post {
                        always {
                            junit allowEmptyResults: true, testResults: 'e2e-results/junit.xml'
                            archiveArtifacts allowEmptyArchive: true, artifacts: 'e2e-results/**, zap-report.html'
                        }
                        failure { sh 'bash scripts/ci/ci-stack.sh logs "$CI_ID" || true' }
                        cleanup {
                            sh 'bash scripts/ci/ci-stack.sh down "$CI_ID"; docker image rm -f "$CI_ID-e2e" >/dev/null 2>&1 || true; rm -rf .ci'
                        }
                    }
                }
            }
        }

        stage('8. Push images') {
            when { anyOf { branch 'main'; branch 'develop'; branch 'release/*' } }
            steps {
                withCredentials([usernamePassword(credentialsId: 'docker-registry-creds', usernameVariable: 'REG_USR', passwordVariable: 'REG_PSW')]) {
                    sh '''
                        set +x
                        set -eu
                        printf '%s' "$REG_PSW" | docker login "$REGISTRY_HOST" --username "$REG_USR" --password-stdin >/dev/null
                        trap 'docker logout "$REGISTRY_HOST" >/dev/null 2>&1 || true' EXIT
                        docker push "$WEB_IMAGE_NAME:$IMAGE_TAG"
                        docker push "$API_IMAGE_NAME:$IMAGE_TAG"
                    '''
                }
            }
        }

        stage('9. Deploy to staging (Osaka)') {
            when { anyOf { branch 'main'; branch 'develop'; branch 'release/*' } }
            steps {
                script {
                    env.CI_DEPLOYED_TO = 'staging (Osaka)'
                    deployTo(host: env.STAGING_IP, env: 'staging', dir: '/home/ubuntu/portfolio-staging',
                             project: 'portfolio-staging', port: '3021', compose: 'docker-compose.staging.yml',
                             sshCred: 'tokyo-ssh-key', infisicalCred: 'portfolio-infisical-staging')
                }
            }
        }

        stage('10. Approval for production') {
            when { anyOf { branch 'main'; branch 'release/*' } }
            steps {
                notify('warning', "⏸️ Waiting for approval: ${env.JOB_NAME} #${env.BUILD_NUMBER} (<${env.BUILD_URL}|Open>)")
                input message: 'Approve deployment to Production?', ok: 'Deploy'
            }
        }

        stage('11. Deploy to production (Singapore)') {
            when { anyOf { branch 'main'; branch 'release/*' } }
            steps {
                script {
                    env.CI_DEPLOYED_TO = 'staging (Osaka), production (Singapore)'
                    deployTo(host: env.PRODUCTION_IP, env: 'prod', dir: '/home/ubuntu/portfolio-production',
                             project: 'portfolio-prod', port: '3020', compose: 'docker-compose.prod.yml',
                             sshCred: 'singapore-ssh-key', infisicalCred: 'portfolio-infisical-prod')
                }
                // The deploy restarts the tunnel; Cloudflare answers 530 until it has re-registered.
                sh '''
                    set -eu
                    for _ in $(seq 1 18); do
                        if curl -fsS --max-time 15 -o /dev/null "$PRODUCTION_URL/api/v1/health"; then
                            echo "Public health OK: $PRODUCTION_URL"; exit 0
                        fi
                        sleep 5
                    done
                    echo "Public health check failed for 90 s: $PRODUCTION_URL"; exit 1
                '''
            }
        }

        // PF-35: last, so the deploys never wait for it. It can only mark the build UNSTABLE.
        // develop: only mutants in code changed since main (`--in-diff`); main: every mutant.
        stage('12. Mutation testing (cargo-mutants)') {
            when { anyOf { branch 'main'; branch 'develop' } }
            steps {
                catchError(buildResult: 'UNSTABLE', stageResult: 'UNSTABLE') {
                    timeout(time: 60, unit: 'MINUTES') {
                        sh 'docker build -f backend/Dockerfile --target mutants --tag "$API_IMAGE_NAME:mutants-$IMAGE_TAG" .'
                        sh '''
                            set -eu
                            set -- cargo mutants --no-shuffle --jobs 2 --copy-target=true --output /src/mutants
                            diff=""
                            if [ "$BRANCH_NAME" != main ]; then
                                # The repository is public: main is fetched without credentials.
                                if git fetch --quiet --no-tags https://github.com/Wannasingh/wannasingh-portfolios.git \
                                        +refs/heads/main:refs/remotes/ci/main \
                                   && base="$(git merge-base HEAD refs/remotes/ci/main)"; then
                                    diff="$(mktemp)"
                                    git diff --relative=backend "$base" HEAD >"$diff"
                                    echo "Mutating only code changed since main ($(grep -c '^+++ ' "$diff" || true) files under backend/)"
                                    set -- "$@" --in-diff /src/mutants.diff
                                else
                                    echo "Could not compare with main: testing every mutant"
                                fi
                            fi
                            docker create --name "$CI_ID-mut" "$API_IMAGE_NAME:mutants-$IMAGE_TAG" "$@" >/dev/null
                            if [ -n "$diff" ]; then docker cp "$diff" "$CI_ID-mut:/src/mutants.diff"; rm -f "$diff"; fi
                            rc=0; docker start -a "$CI_ID-mut" || rc=$?
                            docker cp "$CI_ID-mut:/src/mutants/mutants.out" ./mutants.out || true
                            docker rm -f "$CI_ID-mut" >/dev/null
                            exit $rc
                        '''
                    }
                }
            }
            post {
                always { archiveArtifacts allowEmptyArchive: true, artifacts: 'mutants.out/*.txt, mutants.out/*.json' }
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
                        sh 'set +x; python3 scripts/ci/report_build_to_jira.py || true'
                    }
                } catch (Exception e) {
                    echo "Jira reporting skipped: ${e.getMessage()}"
                }
            }
            sh '''
                bash scripts/ci/ci-stack.sh down "$CI_ID" || true
                for t in tester it mutants; do
                    docker image rm -f "$WEB_IMAGE_NAME:$t-$IMAGE_TAG" "$API_IMAGE_NAME:$t-$IMAGE_TAG" >/dev/null 2>&1 || true
                done
                docker image prune -f >/dev/null 2>&1 || true
            '''
            cleanWs()
        }
        success  { notify('good', "✅ Success: ${env.JOB_NAME} #${env.BUILD_NUMBER}") }
        failure  { notify('danger', "❌ Failed: ${env.JOB_NAME} #${env.BUILD_NUMBER}") }
        unstable { notify('warning', "⚠️ Unstable: ${env.JOB_NAME} #${env.BUILD_NUMBER}") }
        aborted  { notify('#808080', "🛑 Aborted: ${env.JOB_NAME} #${env.BUILD_NUMBER}") }
    }
}
