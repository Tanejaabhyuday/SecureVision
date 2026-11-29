pipeline {
    agent any
    triggers { githubPush() }
    stages {
        stage('Install') { steps { sh 'npm ci' } }
        stage('Unit and API tests') { steps { sh 'npm test' } }
        stage('Selenium') { steps { sh 'npm run test:browser' } }
        stage('Container') { steps { sh 'docker build -t trustpass:$BUILD_NUMBER .' } }
    }
}
