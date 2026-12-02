import { readTransferLink } from "@shared/transfer-link";
import { PendingTorrentUploadLink } from "@renderer/app/directives/add-torrent-modal/add-torrent-modal.directive";

export const bittorrentService = ['$rootScope', '$injector', '$btclients', 'notificationService', function($rootScope, $injector, $btclients, $notify){
    const electorrent = window.electorrent

    this.getClient = function(name) {
        const client = $btclients[name];
        if (client){
            return client.service
        } else {
            throw new Error('Bittorrent client "' + name + '" not available');
        }
    }

    this.changeClient = function(clientName) {
        const service = this.getClient(clientName);
        this.setClient(service);
    }

    this.setClient = function(service) {
        $rootScope.$btclient = service;
        console.info("Changed client to:", service.name || "<unknown>");
    }

    this.setServer = function(server) {
        $rootScope.$btclient = this.getClient(server.client)
        $rootScope.$server = server
        server.updateLastUsed()
    }

    this.getServer = function() {
        return $rootScope.$server
    }

    this.getServerCopy = function() {
        return angular.copy($rootScope.$server)
    }

    this.uploadFromClipboard = async function(askUploadOptions: boolean) {
        const server = $rootScope.$server;
        const uri = (await electorrent.clipboard.readText()).trim();
        if (server !== $rootScope.$server) return;
        const parsed = readTransferLink(uri);
        if (!parsed || parsed.problem) {
            $notify.alert('No torrent link found', parsed?.problem || 'Copy a magnet link or an HTTP or HTTPS torrent URL, then paste again.');
            return;
        }

        const link: PendingTorrentUploadLink = {
            type: 'link',
            uri: parsed.uri
        }

        $rootScope.$broadcast('torrents:add', link, askUploadOptions)
    }
}];
