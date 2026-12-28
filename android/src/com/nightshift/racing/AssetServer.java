package com.nightshift.racing;
import android.content.res.AssetManager;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;

// Read-only HTTP/1.1 server on loopback. A real origin supports module workers,
// ES modules, WASM and byte-range audio without a remote site or file://.
final class AssetServer implements AutoCloseable {
    private final AssetManager assets;
    private final ServerSocket socket;
    private final Map<String,Long> sizes = new HashMap<>();
    private final ExecutorService pool = Executors.newFixedThreadPool(8);
    private Thread acceptor;
    AssetServer(AssetManager assets) throws IOException {
        this.assets=assets;
        try (BufferedReader r=new BufferedReader(new InputStreamReader(assets.open("web-index.tsv"),StandardCharsets.UTF_8))) {
            for(String line;(line=r.readLine())!=null;) {
                int i=line.indexOf('\t'); if(i>0) sizes.put(line.substring(i+1),Long.parseLong(line.substring(0,i)));
            }
        }
        ServerSocket s=new ServerSocket();
        s.setReuseAddress(true);
        InetAddress loop=InetAddress.getByName("127.0.0.1");
        try { s.bind(new InetSocketAddress(loop,18794),32); }
        catch (IOException e) { s.close();s=new ServerSocket(0,32,loop); }
        socket=s;
    }
    String origin(){return "http://127.0.0.1:"+socket.getLocalPort();}
    void start(){
        acceptor=new Thread(new Runnable(){public void run(){
            while(!socket.isClosed()) try{
                final Socket client=socket.accept();pool.execute(new Runnable(){public void run(){serve(client);}});
            }catch(IOException|RejectedExecutionException e){break;}
        }},"nightshift-assets");acceptor.start();
    }
    private static String line(InputStream in) throws IOException {
        ByteArrayOutputStream buf=new ByteArrayOutputStream();
        for(int c;(c=in.read())!=-1;){if(c=='\n')break;if(c!='\r')buf.write(c);if(buf.size()>8192)throw new IOException("Header too long");}
        return buf.toString("UTF-8");
    }
    private static String mime(String p){
        String n=p.toLowerCase(Locale.ROOT);
        if(n.endsWith(".js")||n.endsWith(".mjs"))return "text/javascript; charset=utf-8";
        if(n.endsWith(".css"))return "text/css; charset=utf-8";
        if(n.endsWith(".html"))return "text/html; charset=utf-8";
        if(n.endsWith(".json"))return "application/json";
        if(n.endsWith(".png"))return "image/png";
        if(n.endsWith(".jpg")||n.endsWith(".jpeg"))return "image/jpeg";
        if(n.endsWith(".webp"))return "image/webp";
        if(n.endsWith(".ogg"))return "audio/ogg";
        if(n.endsWith(".wav"))return "audio/wav";
        if(n.endsWith(".wasm"))return "application/wasm";
        return "application/octet-stream";
    }
    private static void reply(OutputStream out,String status,String type,long length,String extra) throws IOException{
        out.write(("HTTP/1.1 "+status+"\r\nContent-Type: "+type+"\r\nContent-Length: "+length+
            "\r\nConnection: close\r\nX-Content-Type-Options: nosniff\r\nCache-Control: no-cache\r\nAccept-Ranges: bytes\r\n"+extra+"\r\n").getBytes(StandardCharsets.US_ASCII));
    }
    private void serve(Socket client){
        try(Socket c=client; InputStream in=new BufferedInputStream(c.getInputStream()); OutputStream out=new BufferedOutputStream(c.getOutputStream())){
            c.setSoTimeout(15000);
            String[] request=line(in).split(" ");if(request.length!=3)return;
            String range=null;for(int i=0;i<64;i++){String h=line(in);if(h.isEmpty())break;if(h.toLowerCase(Locale.ROOT).startsWith("range:"))range=h.substring(6).trim();}
            boolean head="HEAD".equals(request[0]);
            if(!head&&!"GET".equals(request[0])){reply(out,"405 Method Not Allowed","text/plain",0,"");out.flush();return;}
            String path=UriPath.decode(request[1]);if(path.equals("/"))path="/index.html";
            String key=path.startsWith("/")?path.substring(1):"";
            Long len=sizes.get(key);if(len==null){reply(out,"404 Not Found","text/plain",0,"");out.flush();return;}
            long start=0,end=len-1;
            boolean partial=range!=null&&range.startsWith("bytes=")&&!range.contains(",");
            if(partial){
                try{
                    String[] parts=range.substring(6).split("-",-1);
                    if(parts.length!=2)throw new NumberFormatException();
                    if(parts[0].isEmpty())start=Math.max(0,len-Long.parseLong(parts[1]));
                    else {start=Long.parseLong(parts[0]);if(!parts[1].isEmpty())end=Math.min(end,Long.parseLong(parts[1]));}
                    if(start<0||start>=len||end<start)throw new NumberFormatException();
                }catch(NumberFormatException e){reply(out,"416 Range Not Satisfiable","text/plain",0,"Content-Range: bytes */"+len+"\r\n");out.flush();return;}
            }
            long count=end-start+1;
            reply(out,partial?"206 Partial Content":"200 OK",mime(key),count,partial?"Content-Range: bytes "+start+"-"+end+"/"+len+"\r\n":"");
            if(!head)try(InputStream file=assets.open("web/"+key,AssetManager.ACCESS_STREAMING)){
                long skip=start;while(skip>0){long n=file.skip(skip);if(n==0){if(file.read()<0)throw new EOFException();n=1;}skip-=n;}
                byte[] buffer=new byte[32768];while(count>0){int n=file.read(buffer,0,(int)Math.min(buffer.length,count));if(n<0)break;out.write(buffer,0,n);count-=n;}
            }
            out.flush();
        }catch(IOException|IllegalArgumentException ignored){}
    }
    @Override public void close(){try{socket.close();}catch(IOException ignored){}pool.shutdownNow();}
    private static final class UriPath {
        static String decode(String target){String path=target.split("\\?",2)[0];return android.net.Uri.decode(path);}
    }
}
