FROM node:22-bookworm@sha256:a9d1a8d55c021ed343f07bf360b214da01a663c00e1ea1ab925e64b296611a31

RUN apt-get update && apt-get install -y --no-install-recommends \
    xvfb xauth herbstluftwm fonts-liberation=1:1.07.4-11 fonts-noto-color-emoji=2.042-0+deb12u1 \
    libasound2 libgbm1 libgtk-3-0 libnss3 libxss1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /workspace
COPY entrypoint.sh /usr/local/bin/sdar-entrypoint
ENTRYPOINT ["/usr/local/bin/sdar-entrypoint"]
