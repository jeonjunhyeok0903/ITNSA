# Firefox를 화면 없이 띄워 주소를 연다 — 자동 확인(auto.ps1)이 리눅스 게스트의 /root/wsc-ff.py로 복사해 쓴다
#   python3 /root/wsc-ff.py <주소>  → OPEN=OK 와 화면 글 / 인증서를 못 믿으면 OPEN=insecure certificate
#   새 프로필로 열어서 시스템 정책(/etc/firefox/policies)으로 넣은 CA만 본다. 화면에서 프로필에 직접 넣은 CA는 못 보므로 그때는 사람이 확인
#   로그인해야 보이는 화면은 주소 뒤에 할 일을 순서대로 적는다
#     fill '<CSS>' '<글>'  칸에 글 넣기      click '<CSS>'  누르기      gone '<CSS>'  그 칸이 사라질 때까지(로그인 끝)
#     open '<경로>'        다른 화면으로      wait '<글>'    글이 나올 때까지 60초 → WAIT=OK 글 / WAIT=NO 글      text  화면 글(안쪽 틀 포함)
import socket,json,subprocess,tempfile,time,sys,os,shutil
from urllib.parse import urljoin
d=tempfile.mkdtemp();open(d+'/user.js','w').write('user_pref("marionette.port",2829);user_pref("browser.aboutwelcome.enabled",false);')
p=subprocess.Popen(['firefox','--headless','--no-remote','--marionette','--profile',d],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
TEXT='''const t=[],f=d=>{try{t.push(d.body.innerText)}catch(e){}for(const i of d.querySelectorAll("iframe")){try{if(i.contentDocument)f(i.contentDocument)}catch(e){}}};f(document);return t.join("\\n")'''
def rd(s):
    n=b''
    while True:
        c=s.recv(1)
        if c==b':':break
        n+=c
    b=b''
    while len(b)<int(n):b+=s.recv(int(n)-len(b))
    return json.loads(b)
try:
    for i in range(60):
        try:s=socket.create_connection(('127.0.0.1',2829),2);break
        except OSError:time.sleep(1)
    s.settimeout(60);rd(s);k=[0]
    def c(m,a={}):
        k[0]+=1;b=json.dumps([0,k[0],m,a]).encode();s.sendall(str(len(b)).encode()+b':'+b);r=rd(s);return r[2],r[3]
    def js(x):return (c('WebDriver:ExecuteScript',{'script':x,'args':[]})[1] or {}).get('value') or ''
    def find(q):
        e,v=c('WebDriver:FindElement',{'using':'css selector','value':q});return None if e else list(v['value'].values())[0]
    def until(f,n):
        for i in range(n):
            r=f()
            if r:return r
            time.sleep(1)
    def el(q):
        r=until(lambda:find(q),40)
        if not r:print('NOFIND='+q);print(js(TEXT)[:300]);sys.exit(0)
        return r
    c('WebDriver:NewSession',{'capabilities':{'alwaysMatch':{'acceptInsecureCerts':False}}})
    e,_=c('WebDriver:Navigate',{'url':sys.argv[1]})
    if e:print('OPEN='+e['error'],e['message'][:160]);sys.exit(0)
    print('OPEN=OK');a=sys.argv[2:]
    if not a:print(js('return document.body.innerText')[:200])
    while a:
        w=a.pop(0)
        if w=='fill':q=el(a.pop(0));c('WebDriver:ElementSendKeys',{'id':q,'text':a.pop(0)})
        elif w=='click':c('WebDriver:ElementClick',{'id':el(a.pop(0))});time.sleep(1)
        elif w=='gone':
            q=a.pop(0)
            if not until(lambda:not find(q),40):print('STILL='+q);print(js(TEXT)[:300])
        elif w=='open':c('WebDriver:Navigate',{'url':urljoin(c('WebDriver:GetCurrentURL')[1]['value'],a.pop(0))})
        elif w=='wait':q=a.pop(0);print('WAIT='+('OK ' if until(lambda:q in js(TEXT),60) else 'NO ')+q)
        elif w=='text':print(js(TEXT)[:1500])
        else:print('모르는 말: '+w);break
finally:p.kill();shutil.rmtree(d,ignore_errors=True)
