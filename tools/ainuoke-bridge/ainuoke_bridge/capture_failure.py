"""Bounded, redacted failures. No authentication response/header is evidence."""
from datetime import datetime, timezone
import json
import re
import traceback
from urllib.parse import quote
from base64 import b64encode

SOURCE_CODES = {'invalid_credential','auth_expired','source_account_mismatch','source_scope_mismatch',
                'selected_source_scope_mismatch','selected_source_query_refused','selected_source_secret_reflection',
                'catalog_identity_ambiguous','source_tls_untrusted'}


def redact(value, secrets=(), depth=0):
    if depth > 10:
        return '[DEPTH_LIMIT]'
    if isinstance(value, str):
        for secret in filter(None, secrets):
            for form in {secret, quote(secret, safe=''), json.dumps(secret, ensure_ascii=False)[1:-1], b64encode(secret.encode()).decode()}:
                value = value.replace(form, '[REDACTED]')
        value = re.sub(r'(?i)\bBearer\s+[^\s,;]+', 'Bearer [REDACTED]', value)
        value = re.sub(r'\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+', '[REDACTED]', value)
        value = re.sub(r'(?i)\b(?:authorization|cookie|password|passwd|token|session(?:id)?)\s*[:=]\s*[^\r\n,}]+', '[REDACTED]', value)
        value = re.sub(r'(?i)https?://[^\s/@:]+:[^\s/@]+@', 'https://[REDACTED]@', value)
        return value[:2048]
    if isinstance(value, dict):
        return {k: redact(v, secrets, depth+1) for k, v in list(value.items())[:1000]
                if not re.search(r'(?i)password|passwd|credential|authorization|cookie|token|session|^pwd$', k)}
    if isinstance(value, (list, tuple)):
        return [redact(v, secrets, depth+1) for v in value[:10000]]
    return value


class CaptureFault(Exception):
    def __init__(self, code, scope='REPORT', rule_id='CAPTURE.VALIDATION', *, actual=None, expected=None, retryable=True):
        super().__init__(code)
        self.code, self.scope, self.rule_id = code, scope, rule_id
        self.actual, self.expected, self.retryable = actual, expected, retryable


def failure(error, *, scope='CONTRACT', rule_id='CAPTURE.UNKNOWN', code=None, secrets=(), **context):
    from .ainuoke_client import InvalidCredentialError, AuthExpiredError, NetworkAinuokeError
    code = ('invalid_credential' if isinstance(error,InvalidCredentialError) else 'auth_expired' if isinstance(error,AuthExpiredError)
            else 'source_tls_untrusted' if isinstance(error,NetworkAinuokeError) and getattr(error,'transport_category',None)=='tls_error'
            else 'source_unavailable' if isinstance(error,NetworkAinuokeError)
            else getattr(error,'code',code) or 'source_capture_validation_failed')
    retryable = getattr(error, 'retryable', isinstance(error, NetworkAinuokeError))
    chain, seen, current = [], set(), error
    while current is not None and len(chain) < 8 and id(current) not in seen:
        seen.add(id(current)); frames = traceback.extract_tb(current.__traceback__)
        location = None
        if frames:
            frame = frames[-1]; path = frame.filename.replace('\\', '/')
            for prefix in ('tools/ainuoke-bridge/', 'ainuoke_bridge/'):
                if prefix in path:
                    location = path[path.index(prefix):]+':'+str(frame.lineno); break
        chain.append({'type': type(current).__name__, 'message': str(current), 'location': location})
        current = current.__cause__ or (None if current.__suppress_context__ else current.__context__)
    return redact({'schemaVersion':'ainuoke-sync-failure.v1','code':code,
        'scope':'SOURCE' if code in SOURCE_CODES else 'REQUEST' if isinstance(error,NetworkAinuokeError) else getattr(error, 'scope', scope),
        'retryable':bool(retryable and code not in SOURCE_CODES),'ruleId':getattr(error, 'rule_id', rule_id),
        'originalType':type(error).__name__,'message':str(error) or code,'exceptionChain':chain,
        **({'actual':error.actual,'expected':error.expected} if hasattr(error,'actual') else {}),
        'finishedAt':datetime.now(timezone.utc).isoformat(),**context},secrets)
