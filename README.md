# Valley Jet

## Akele khelna (Free Flight / Play with Bots)
`index.html` ko browser mein kholo. 3D engine CDN se aata hai, isliye internet chahiye.

## Multiplayer
Node.js 18+ chahiye.

    npm install
    npm start

Phir `http://localhost:3000` kholo. Same Wi-Fi wale dost `http://<aapke-computer-ka-IP>:3000` kholein
(firewall port 3000 ko allow kare).

Internet par sabke liye: is poore folder ko kisi Node.js hosting par daalo jo WebSocket support karti ho.
Server `PORT` environment variable use karta hai. Sirf static hosting (jaise sirf files upload karna)
se multiplayer nahi chalega.

## Rules
- Ek race mein 5 jet. Quick Match 30 s tak players ka intezaar karta hai, phir khaali seats par bots.
- Friends room: room code ya invite link bhejo, host race shuru karta hai.
- Multiplayer mein crash karne par 3 second baad thoda peeche se wapas udaan. Jets aapas mein takraate nahi.

## Publish se pehle dhyan do
- Race time har player ka browser khud bhejta hai, isliye cheating roki nahi gayi hai.
- Rooms server ki memory mein hain: restart par khatam, aur ek hi server instance chalao.
"# Valley-Jet" 
