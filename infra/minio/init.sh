#!/bin/sh
# -----------------------------------------------------------------------------
# Inicialização do MinIO (executado pelo serviço `minio-init`, imagem pgsty/mc).
#
#  1. Cria o bucket (idempotente).
#  2. Aplica política anônima de LEITURA apenas para "<prefixo>/*"
#     (o restante do bucket continua privado; listagem não é permitida).
#  3. Configura CORS do bucket para a origem do front-end.
# -----------------------------------------------------------------------------
set -eu

: "${MINIO_ENDPOINT:?MINIO_ENDPOINT é obrigatório}"
: "${MINIO_ROOT_USER:?MINIO_ROOT_USER é obrigatório}"
: "${MINIO_ROOT_PASSWORD:?MINIO_ROOT_PASSWORD é obrigatório}"
: "${MINIO_BUCKET:?MINIO_BUCKET é obrigatório}"
MINIO_PUBLIC_PREFIX="${MINIO_PUBLIC_PREFIX:-thumbnails}"
MINIO_CORS_ALLOWED_ORIGIN="${MINIO_CORS_ALLOWED_ORIGIN:-http://localhost:5173}"

ALIAS="atlas"
TARGET="${ALIAS}/${MINIO_BUCKET}"
WORKDIR="$(mktemp -d)"

echo "==> Conectando em ${MINIO_ENDPOINT}"
attempt=0
until mc alias set "${ALIAS}" "${MINIO_ENDPOINT}" "${MINIO_ROOT_USER}" "${MINIO_ROOT_PASSWORD}" >/dev/null 2>&1; do
  attempt=$((attempt + 1))
  if [ "${attempt}" -ge 30 ]; then
    echo "ERRO: não foi possível conectar ao MinIO." >&2
    exit 1
  fi
  sleep 2
done

echo "==> Garantindo bucket '${MINIO_BUCKET}'"
mc mb --ignore-existing "${TARGET}"

echo "==> Aplicando política pública (somente leitura) para '${MINIO_PUBLIC_PREFIX}/*'"
cat > "${WORKDIR}/policy.json" <<EOF
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "PublicReadThumbnails",
      "Effect": "Allow",
      "Principal": { "AWS": ["*"] },
      "Action": ["s3:GetObject"],
      "Resource": ["arn:aws:s3:::${MINIO_BUCKET}/${MINIO_PUBLIC_PREFIX}/*"]
    }
  ]
}
EOF
mc anonymous set-json "${WORKDIR}/policy.json" "${TARGET}"

echo "==> Configurando CORS do bucket para '${MINIO_CORS_ALLOWED_ORIGIN}'"
cat > "${WORKDIR}/cors.xml" <<EOF
<CORSConfiguration>
  <CORSRule>
    <AllowedOrigin>${MINIO_CORS_ALLOWED_ORIGIN}</AllowedOrigin>
    <AllowedMethod>GET</AllowedMethod>
    <AllowedMethod>HEAD</AllowedMethod>
    <AllowedMethod>PUT</AllowedMethod>
    <AllowedMethod>POST</AllowedMethod>
    <AllowedMethod>DELETE</AllowedMethod>
    <AllowedHeader>*</AllowedHeader>
    <ExposeHeader>ETag</ExposeHeader>
    <ExposeHeader>Content-Length</ExposeHeader>
    <ExposeHeader>Content-Type</ExposeHeader>
    <MaxAgeSeconds>3600</MaxAgeSeconds>
  </CORSRule>
</CORSConfiguration>
EOF
# CORS por bucket depende da versão do servidor MinIO. Caso não seja suportado,
# o CORS em nível de servidor (MINIO_API_CORS_ALLOW_ORIGIN no docker-compose)
# já restringe a mesma origem — por isso a falha aqui não é fatal.
if mc cors set "${TARGET}" "${WORKDIR}/cors.xml" 2>"${WORKDIR}/cors.err"; then
  echo "    CORS do bucket aplicado."
else
  echo "    AVISO: CORS por bucket não suportado por este servidor ($(tr -d '\n' < "${WORKDIR}/cors.err"))."
  echo "    Usando CORS global do servidor (MINIO_API_CORS_ALLOW_ORIGIN=${MINIO_CORS_ALLOWED_ORIGIN})."
fi

echo "==> Política anônima efetiva:"
mc anonymous get-json "${TARGET}"

rm -rf "${WORKDIR}"
echo "==> MinIO pronto: bucket '${MINIO_BUCKET}' configurado."
