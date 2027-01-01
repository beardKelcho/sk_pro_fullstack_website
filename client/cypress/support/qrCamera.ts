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
    // A fixed downsample can blur the same QR modules on every frame.
    // Move the original label closer as a person would, keeping it centered.
    const sizes = [200, 240, 280, 300, 280, 240];
    let frameIndex = 0;
    const frame = () => {
      const size = sizes[Math.floor(frameIndex++ / 5) % sizes.length];
      context.fillStyle = 'white';
      context.fillRect(0, 0, 640, 480);
      context.drawImage(image, (640 - size) / 2, (480 - size) / 2, size, size);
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
