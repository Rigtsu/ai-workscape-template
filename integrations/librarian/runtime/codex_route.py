"""Use the existing Hermes provider session in memory. Never export credential values."""
import os, re
from pathlib import Path
from urllib.parse import urlsplit

def connect():
    from hermes_constants import set_hermes_home_override,reset_hermes_home_override,get_hermes_home
    from hermes_cli.auth_codex import resolve_codex_runtime_credentials
    account=Path(os.environ['LOCALAPPDATA'])/'Hermes'
    token=set_hermes_home_override(account)
    try:
        assert get_hermes_home().resolve()==account.resolve()
        runtime=resolve_codex_runtime_credentials()
    finally:
        reset_hermes_home_override(token)
    if runtime['base_url'].rstrip('/')!='https://chatgpt.com/backend-api/codex':
        raise ValueError('CodexRoute')
    return {k:runtime[k] for k in ('provider','base_url','api_key')}

def models(runtime):
    import httpx
    from agent.model_metadata import fetch_codex_catalog_entries, _codex_catalog_probe_allowed
    from agent.codex_headers import codex_account_headers
    from hermes_cli.codex_models import _ranked_slugs
    from agent.reasoning_effort import codex_supported_efforts
    key=runtime['api_key']
    base=runtime['base_url']
    if not _codex_catalog_probe_allowed(key,base):
        raise ValueError('Login')
    def get(url):
        if urlsplit(url)[:3]!=('https','chatgpt.com','/backend-api/codex/models'):
            raise ValueError('CatalogRoute')
        return httpx.get(url,headers={'Authorization':'Bearer '+key,**codex_account_headers(key)},timeout=15,trust_env=False)
    entries,status=fetch_codex_catalog_entries(get,base_url=base)
    if not entries: raise RuntimeError('Catalog '+str(status))
    out={}
    for name in _ranked_slugs(entries):
        if not re.fullmatch(r'[a-z0-9][a-z0-9.\-]{1,63}',name): continue
        row=next(x for x in entries if x.get('slug')==name)
        opts=row.get('supported_reasoning_levels') or []
        offered=[o.get('effort') if isinstance(o,dict) else o for o in opts]
        levels=[x for x in codex_supported_efforts(name) if x in offered]
        if levels: out[name]=levels
    if not out: raise ValueError('NoLevels')
    return out
