# XMPP 채팅 서버에 로그인해 메시지를 주고받는다 — 자동 확인(auto.ps1)이 리눅스 게스트의 /root/wsc-chat.py로 복사해 쓴다
#   python3 /root/wsc-chat.py 계정@도메인 암호 answer 초            온 메시지에 "글 받음"이라고 답한다(뒤에서 돌려 둔다)
#   python3 /root/wsc-chat.py 계정@도메인 암호 send 상대@도메인 글   연락처로 추가하고 보낸 뒤 답장을 30초 기다린다
#   찍는 것: TLS=OK(시스템이 믿는 인증서) · LOGIN=OK · GOT=보낸 사람 글 · REPLY=보낸 사람 글 / 안 되면 =NO 이유
import socket,ssl,sys,re,time,base64,subprocess
from xml.sax.saxutils import escape,unescape
me,pw,mode,rest=sys.argv[1],sys.argv[2],sys.argv[3],sys.argv[4:]
user,dom=me.split('@')
def srv():
    try:r=subprocess.run(['dig','+short','SRV','_xmpp-client._tcp.'+dom],capture_output=True,text=True,timeout=15).stdout.split()
    except Exception:r=[]
    return (r[3].rstrip('.'),int(r[2])) if len(r)>=4 else (dom,5222)
class X:
    def __init__(s):s.b='';s.s=socket.create_connection(srv(),15);s.open()
    def send(s,t):s.s.sendall(t.encode())
    def until(s,p,sec=20):   # 정규식이 나올 때까지 읽는다. 읽은 만큼 버린다
        end=time.time()+sec
        while True:
            m=re.search(p,s.b,re.S)
            if m:s.b=s.b[m.end():];return m
            left=end-time.time()
            if left<=0:return None
            s.s.settimeout(left)
            try:d=s.s.recv(65536)
            except (socket.timeout,TimeoutError):return None
            if not d:return None
            s.b+=d.decode('utf8','replace')
    def open(s):
        s.send("<?xml version='1.0'?><stream:stream to='%s' xmlns='jabber:client' xmlns:stream='http://etherx.jabber.org/streams' version='1.0'>"%dom)
        m=s.until(r'<stream:features.*?(?:</stream:features>|<stream:features/>)');s.f=m.group(0) if m else ''
    def tls(s):
        s.send("<starttls xmlns='urn:ietf:params:xml:ns:xmpp-tls'/>")
        if not s.until(r'<proceed'):return False
        raw=s.s;ok='OK'
        c=ssl.create_default_context();c.verify_flags&=~getattr(ssl,'VERIFY_X509_STRICT',0)     # Python 3.13부터 keyUsage 없는 CA를 거절한다 — Gajim·Pidgin은 받아들이므로 그 검사만 뺀다
        try:s.s=c.wrap_socket(raw,server_hostname=dom)
        except ssl.SSLError as e:print('TLS=NO',getattr(e,'verify_message','') or e.reason);return False
        print('TLS=OK');s.b='';s.open();return True
def message(x,sec):
    m=x.until(r"<message\b[^>]*?from=['\"]([^'\"]+)['\"][^>]*>(?:(?!</message>).)*?<body[^>]*>(.*?)</body>.*?</message>",sec)
    return (m.group(1),unescape(m.group(2))) if m else None
try:x=X()
except OSError as e:print('LOGIN=NO 연결 안 됨',e);sys.exit(0)
if 'starttls' in x.f and not x.tls():sys.exit(0)
x.send("<auth xmlns='urn:ietf:params:xml:ns:xmpp-sasl' mechanism='PLAIN'>%s</auth>"%base64.b64encode(('\0%s\0%s'%(user,pw)).encode()).decode())
r=x.until(r'<(success|failure)\b.*?(?:/>|</\1>)')
if not r or r.group(1)!='success':print('LOGIN=NO',r.group(0)[:160] if r else '대답 없음');sys.exit(0)
x.b='';x.open();x.send("<iq type='set' id='b1'><bind xmlns='urn:ietf:params:xml:ns:xmpp-bind'><resource>wsc%d</resource></bind></iq>"%(time.time()%1000))
r=x.until(r'<jid>(.*?)</jid>')
if not r:print('LOGIN=NO 연결 이름을 받지 못함');sys.exit(0)
x.send('<presence/>');print('LOGIN=OK',r.group(1),flush=True)
if mode=='answer':
    end=time.time()+int(rest[0] if rest else 60)
    while time.time()<end:
        g=message(x,end-time.time())
        if not g:break
        print('GOT=%s %s'%(g[0].split('/')[0],g[1]),flush=True);x.send("<message to='%s' type='chat'><body>%s</body></message>"%(escape(g[0],{"'":'&apos;'}),escape(g[1]+' 받음')))
else:
    to,t=rest[0],' '.join(rest[1:])
    x.send("<iq type='set' id='r1'><query xmlns='jabber:iq:roster'><item jid='%s'/></query></iq><presence to='%s' type='subscribe'/>"%(to,to))
    x.send("<message to='%s' type='chat' id='m1'><body>%s</body></message>"%(to,escape(t)))
    g=message(x,30);print('REPLY=%s %s'%(g[0].split('/')[0],g[1]) if g else 'REPLY=NO')
x.send('</stream:stream>')
