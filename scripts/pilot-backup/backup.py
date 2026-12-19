"""Scheduled pilot backup. Never log database, bucket credentials or row values."""
import hashlib
import os
import re
import sys
import subprocess
from psycopg import OperationalError
from datetime import date, datetime, timedelta, timezone

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError
from archive import ROME, capture

BUCKET = "pizzaos-pilot-backup"
PREFIX = "daily/"


def storage():
    account = os.environ["R2_ACCOUNT_ID"].strip()
    if not re.fullmatch("[0-9a-f]{32}", account):
        raise ValueError("Invalid account")
    return boto3.client("s3", region_name="auto",
                        endpoint_url=f"https://{account}.eu.r2.cloudflarestorage.com",
                        aws_access_key_id=os.environ["R2_ACCESS_KEY_ID"].strip(),
                        aws_secret_access_key=os.environ["R2_SECRET_ACCESS_KEY"].strip(),
                        config=Config(signature_version="s3v4", request_checksum_calculation="when_required",
                                      response_checksum_validation="when_required", retries={"max_attempts": 2}))


def key(day):
    return PREFIX + day.isoformat() + ".age"


def metadata(client, name):
    try:
        return client.head_object(Bucket=BUCKET, Key=name)
    except ClientError as error:
        if error.response["Error"]["Code"] in ("404", "NoSuchKey"):
            return None
        raise


def verified(client, name, expected=None):
    response = client.get_object(Bucket=BUCKET, Key=name)
    blob = response["Body"].read()
    digest = hashlib.sha256(blob).hexdigest()
    if (not blob.startswith(b"age-encryption.org/v1") or len(blob) != response["ContentLength"]
            or digest != response["Metadata"].get("sha256") or expected is not None and digest != expected):
        raise ValueError("Invalid remote copy")
    return blob


def publish(client, day, content):
    name = key(day)
    if not content.startswith(b"age-encryption.org/v1"):
        raise ValueError("Encryption required")
    digest = hashlib.sha256(content).hexdigest()
    print("prepared", day, digest, flush=True)
    try:
        client.put_object(Bucket=BUCKET, Key=name, Body=content, Metadata={"sha256": digest},
                          IfNoneMatch="*", ContentType="application/octet-stream")
    except Exception:
        # A dropped acknowledgement is not proof of failure. Never retry by overwriting.
        if not metadata(client, name):
            raise
    verified(client, name, digest)
    return digest


def check(client, today, first):
    if not metadata(client, key(today)):
        raise ValueError("Missing daily copy")
    verified(client, key(today))
    if first > today:
        raise ValueError("Invalid activation date")
    required = {key(today - timedelta(days=i)) for i in range(min(14, (today - first).days + 1))}
    # Lifecycle expiry is asynchronous. Alert if a full extra day has elapsed.
    for page in client.get_paginator("list_objects_v2").paginate(Bucket=BUCKET, Prefix=PREFIX):
        for item in page.get("Contents", []):
            required.discard(item["Key"])
            if item["LastModified"] + timedelta(days=15) <= datetime.now(timezone.utc):
                raise ValueError("Overdue expiration")
    if required:
        raise ValueError("Missing daily backups")


def main():
    client = storage()
    day = datetime.now(ROME).date()
    if sys.argv[1:] == ["--check"]:
        check(client, day, date.fromisoformat(os.environ["BACKUP_START"]))
        print("verified", day)
        return
    if sys.argv[1:]:
        raise ValueError("Unexpected argument")
    if os.environ.get("SCHEDULED") == "true" and datetime.now(ROME).hour != 4:
        print("::warning::Esecuzione oltre la finestra delle 04")
    name = key(day)
    if metadata(client, name):
        verified(client, name)
        print("existing", day)
        return
    content, instant = capture(os.environ["PIZZAOS_MIGRATION_DATABASE_URL"],
                               os.environ["BACKUP_RECIPIENT"].strip())
    if instant.astimezone(ROME).date() != day:
        raise ValueError("Date changed")
    print("verified", day, len(content), publish(client, day, content))


def failure_category(error):
    # Deliberately map to fixed labels. Provider errors can contain customer or connection data.
    stage = "export" if isinstance(error, subprocess.CalledProcessError) else "connection"
    if not isinstance(error, (subprocess.CalledProcessError, OperationalError)):
        return type(error).__name__
    detail = str(error.stderr if stage == "export" else error).lower()
    for pattern, category in (("certificate", "tls"), ("ssl error", "tls"), ("password", "auth"),
                              ("permission denied", "permissions"), ("timeout", "timeout"),
                              ("snapshot", "snapshot"), ("resolve", "dns")):
        if pattern in detail:
            return stage + "_" + category
    return stage + "_failed"


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print("backup_failed", failure_category(error), file=sys.stderr)
        sys.exit(1)
