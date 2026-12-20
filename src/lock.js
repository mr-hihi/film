// Asks for the site password on the lock page, then returns the viewer to the page they were opening.
// ES5 only: older webOS browsers run an old Chromium.
(function () {
  var PATH_ON_THIS_SITE = /^\/[^\/\\]/;

  var form = document.getElementById('lock');
  var passwordInput = document.getElementById('password');
  var notice = document.getElementById('notice');
  var password = form.getAttribute('data-password');
  var unlockedKey = form.getAttribute('data-unlocked-key');

  // The locked page put its own address after "#". Anyone can write that part of a link,
  // so an address leading to another site is not followed.
  function pageBeingOpened() {
    var address;
    try {
      address = decodeURIComponent(location.hash.slice(1));
    } catch (malformedAddress) {
      address = '';
    }
    return PATH_ON_THIS_SITE.test(address) ? address : 'index.html';
  }

  function enterWhenPasswordIsRight() {
    if (passwordInput.value !== password) return false;
    try {
      sessionStorage.setItem(unlockedKey, '1');
    } catch (storageRefused) {
      // Leaving now would loop: every page sends a browser that kept nothing straight back here.
      notice.textContent = 'Trình duyệt này không lưu được trạng thái mở khóa';
      return true;
    }
    location.replace(pageBeingOpened());
    return true;
  }

  // The right password opens the site as soon as it is complete, without a trip to the OK key.
  passwordInput.addEventListener('input', enterWhenPasswordIsRight);
  form.addEventListener('submit', function (event) {
    event.preventDefault();
    if (enterWhenPasswordIsRight()) return;
    notice.textContent = 'Sai mật khẩu';
    passwordInput.value = '';
    passwordInput.focus();
  });
  passwordInput.focus();
})();
