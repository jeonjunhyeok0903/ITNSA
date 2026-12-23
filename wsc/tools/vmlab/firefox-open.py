# Firefox를 화면 없이 띄워 주소를 연다 — 자동 확인(auto.ps1)이 리눅스 게스트의 /root/wsc-ff.py로 복사해 쓴다
#   python3 /root/wsc-ff.py <주소>  → OPEN=OK 와 화면 글 / 인증서를 못 믿으면 OPEN=insecure certificate
#   새 프로필로 열어서 시스템 정책(/etc/firefox/policies)으로 넣은 CA만 본다. 화면에서 프로필에 직접 넣은 CA는 못 보므로 그때는 사람이 확인
import socket,json,subprocess,tempfile,time,sys,os,shutil
d=tempfile.mkdtemp();open(d+'/user.js','w').write('user_pref("marionette.port",2829);user_pref("browser.aboutwelcome.enabled",false);')
p=subprocess.Popen(['firefox','--headless','--no-remote','--marionette','--profile',d],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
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
    c('WebDriver:NewSession',{'capabilities':{'alwaysMatch':{'acceptInsecureCerts':False}}})
    e,_=c('WebDriver:Navigate',{'url':sys.argv[1]})
    if e:print('OPEN='+e['error'],e['message'][:160])
    else:print('OPEN=OK');print(c('WebDriver:ExecuteScript',{'script':'return document.body.innerText','args':[]})[1]['value'][:200])
finally:p.kill();shutil.rmtree(d,ignore_errors=True)
