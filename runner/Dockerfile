FROM ubuntu:22.04

# Avoid prompts from apt
ENV DEBIAN_FRONTEND=noninteractive

# Install dependencies
RUN apt-get update && apt-get install -y \
    curl \
    sudo \
    git \
    jq \
    tar \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Install Docker CLI (the deploy command controls host Docker via mounted socket)
RUN curl -fsSL https://get.docker.com -o get-docker.sh && \
    sh get-docker.sh && \
    rm get-docker.sh

# Create a user for the runner. Do not add it to the sudo group or the docker group.
RUN useradd -m -s /bin/bash runner

# Install the deploy command and its Compose file. Only root can change them.
COPY docker-compose.yml /etc/spelwijsheid/docker-compose.yml
COPY runner/deploy.sh /usr/local/sbin/spelwijsheid-deploy
COPY runner/sudoers /etc/sudoers.d/spelwijsheid-deploy
RUN chmod 0755 /etc/spelwijsheid /usr/local/sbin/spelwijsheid-deploy && \
    chmod 0644 /etc/spelwijsheid/docker-compose.yml && \
    chmod 0440 /etc/sudoers.d/spelwijsheid-deploy && \
    visudo -c

# Set working directory
WORKDIR /home/runner

# Download and extract GitHub Actions runner
ARG RUNNER_VERSION
RUN curl -o actions-runner-linux-x64-${RUNNER_VERSION}.tar.gz -L \
    https://github.com/actions/runner/releases/download/v${RUNNER_VERSION}/actions-runner-linux-x64-${RUNNER_VERSION}.tar.gz && \
    tar xzf actions-runner-linux-x64-${RUNNER_VERSION}.tar.gz && \
    rm actions-runner-linux-x64-${RUNNER_VERSION}.tar.gz && \
    mkdir -p /home/runner/_work && \
    chown -R runner:runner /home/runner

# Switch to runner user
USER runner

# Copy entrypoint script
COPY --chown=runner:runner runner/entrypoint.sh /home/runner/entrypoint.sh
RUN chmod +x /home/runner/entrypoint.sh

ENTRYPOINT ["/home/runner/entrypoint.sh"]
