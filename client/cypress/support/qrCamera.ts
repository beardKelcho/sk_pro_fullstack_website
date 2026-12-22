// Feed the printed image through the browser video decoder, without a physical webcam.
export function useLabelCamera(dataUrl: string) {
  let track: MediaStreamTrack;
  cy.window().then(async win => {
    const canvas = win.document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 480;
    const context = canvas.getContext('2d')!;
    const image = win.document.createElement('img');
    image.src = dataUrl;
    await image.decode();
    const frame = () => {
      context.fillStyle = 'white';
      context.fillRect(0, 0, 640, 480);
      context.drawImage(image, 220, 140, 200, 200);
    };
    frame();
    const stream = canvas.captureStream(10);
    track = stream.getVideoTracks()[0];
    const timer = win.setInterval(() => {
      if (track.readyState === 'ended') win.clearInterval(timer);
      else frame();
    }, 100);
    Cypress.sinon.stub(win.navigator.mediaDevices, 'getUserMedia').resolves(stream);
  });
  return () => cy.then(() => expect(track.readyState).to.eq('ended'));
}
